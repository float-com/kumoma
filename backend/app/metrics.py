from datetime import date, datetime, timedelta, timezone
import json
import os
import sqlite3
from pathlib import Path
from urllib.parse import quote, unquote

from fastapi import Request

from .models import PAGE_TITLES, PageView
from .security import ip_hash
from .site_settings import stored_works


_read_errors = (OSError, ValueError, IndexError, AttributeError)

if os.name == "nt":
    import ctypes as ct
    from ctypes import wintypes as wt

    class _Counters(ct.Structure):
        _fields_ = [("cb", wt.DWORD), ("faults", wt.DWORD)] + [
            (field, ct.c_size_t) for field in (
                "peak", "working", "peak_paged", "paged", "peak_nonpaged",
                "nonpaged", "pagefile", "peak_pagefile",
            )
        ]

    _read_errors += (ct.ArgumentError,)
    try:
        _GetCurrentProcess = ct.windll.kernel32.GetCurrentProcess
        _GetCurrentProcess.argtypes = []
        _GetCurrentProcess.restype = wt.HANDLE
        _GetProcessMemoryInfo = ct.windll.psapi.GetProcessMemoryInfo
        _GetProcessMemoryInfo.argtypes = [wt.HANDLE, ct.POINTER(_Counters), wt.DWORD]
        _GetProcessMemoryInfo.restype = wt.BOOL
    except (OSError, AttributeError):
        _GetProcessMemoryInfo = None


def memory_mb() -> float | None:
    """当前进程工作集或常驻内存。无法读取时保留空值，避免将未知量显示为零。"""
    try:
        if os.name == "nt":
            if _GetProcessMemoryInfo is None:
                return None
            stats = _Counters()
            stats.cb = ct.sizeof(stats)
            if not _GetProcessMemoryInfo(_GetCurrentProcess(), ct.byref(stats), stats.cb):
                return None
            size = stats.working
        else:
            pages = int(Path("/proc/self/statm").read_text().split()[1])
            size = pages * os.sysconf("SC_PAGE_SIZE")
        return round(size / 1024**2, 1)
    except _read_errors:
        return None


def today() -> date:
    return datetime.now(timezone(timedelta(hours=8))).date()


def _work_paths(conn: sqlite3.Connection, static_titles: dict[str, str]) -> dict[str, tuple[str, str]]:
    # 用当前事务内的在线配置解析路由，不信任访客提交的标题，也不缓存已经改名或撤下的作品。
    row = conn.execute("SELECT value_json FROM site_settings WHERE key='works'").fetchone()
    return _work_map(row[0] if row else None, static_titles)


def _work_map(raw: str | None, static_titles: dict[str, str]) -> dict[str, tuple[str, str]]:
    works = stored_works(json.loads(raw) if raw else None)
    hidden = set(works.hidden_static_slugs)
    paths = {}
    for slug, title in static_titles.items():
        if slug not in hidden:
            path = f"/works/{quote(slug)}/"
            paths[path] = (path, title)
    for work in works.items:
        paths["/works/view/?slug=" + quote(work.slug)] = (f"work:{work.id}", work.title)
    return paths


def record_view(request: Request, conn: sqlite3.Connection, view: PageView) -> bool:
    visitor = ip_hash(request)
    limiter = request.app.state.view_limits
    if limiter.try_take(("views", visitor), 120, 60):
        return False
    path = view.path
    if view.kind == "blog":
        if view.path.startswith("/blog/read/?slug="):
            slug = unquote(view.path.removeprefix("/blog/read/?slug="))
            post = conn.execute(
                "SELECT id,title,created_at FROM posts WHERE slug=? AND status='published' AND content_md IS NOT NULL",
                (slug,),
            ).fetchone()
            # Slug 可以修改和复用。在线稿的去重和跨日聚合都使用相同的文章身份。
            if post:
                path = f"post:{post['id']}:{post['created_at']}"
        else:
            slug = unquote(view.path.removeprefix("/blog/").removesuffix("/"))
            post = request.app.state.static_posts.get(slug)
        if not post:
            return False
        title = post["title"]
    elif view.kind == "page":
        title = PAGE_TITLES[view.path]
    else:
        work = _work_paths(conn, request.app.state.work_titles).get(path)
        if not work:
            return False
        path, title = work
    key = (visitor, path)
    if limiter.try_take(key, 1, 600):
        return False
    try:
        with conn:
            conn.execute("""
                INSERT INTO page_views(path,day,kind,title,views)
                VALUES(:path, :day, :kind, :title, 1)
                ON CONFLICT(path,day) DO UPDATE SET views=page_views.views+1, title=excluded.title
            """, {"path": path, "day": today().isoformat(), "kind": view.kind, "title": title})
    except sqlite3.Error:
        limiter.clear(key)
        raise
    return True


# 同一个 SELECT 既保证一致快照，也避免查询榜单时逐篇回表或把 Markdown 搬入 Python。
# 两类互动各取最新 5 条后再归并。仅序列化展示所需字段。
_STATS = """
WITH
  history AS (SELECT value_json, updated_at FROM site_settings WHERE key='views_history_v1'),
  live AS (
    SELECT path, kind, day, views FROM page_views
    WHERE day >= COALESCE((SELECT updated_at FROM history), '')
  ),
  days AS (
    SELECT day, SUM(views) AS views FROM live GROUP BY day
    UNION ALL SELECT key, value FROM json_each((SELECT value_json FROM history), '$.days')
  ),
  articles AS (
    SELECT COUNT(*) FILTER (WHERE status='published') AS published_posts,
           COUNT(*) FILTER (WHERE status='private') AS private_posts,
           COUNT(*) FILTER (WHERE status='draft') AS draft_posts,
           COALESCE(SUM(likes), 0) AS total_likes
    FROM posts WHERE status != 'draft' OR content_md IS NOT NULL
  ),
  media AS (
    SELECT COUNT(*) AS media_count, COALESCE(SUM(size_bytes), 0) AS media_bytes FROM media_assets
  ),
  replies AS (
    SELECT 'comment' AS kind, c.id, c.nickname, substr(c.content, 1, 100) AS preview,
           p.title AS target, c.created_at
    FROM post_comments c JOIN posts p ON c.post_slug=p.slug
    ORDER BY c.created_at DESC, c.id DESC LIMIT 5
  ),
  papers AS (
    SELECT 'guestbook' AS kind, id, nickname, substr(content, 1, 100) AS preview,
           '纸笺留言墙' AS target, created_at
    FROM guestbook ORDER BY created_at DESC, id DESC LIMIT 5
  ),
  recent AS (
    SELECT * FROM replies UNION ALL SELECT * FROM papers
    ORDER BY created_at DESC, id DESC, kind LIMIT 5
  ),
  blogs AS (
    SELECT path, SUM(views) AS views FROM (
        SELECT path, views FROM live WHERE kind='blog'
        UNION ALL SELECT key, value FROM json_each((SELECT value_json FROM history), '$.blog')
    ) GROUP BY path ORDER BY views DESC, path LIMIT 5
  ),
  works AS (
    SELECT path, SUM(views) AS views FROM (
        SELECT path, views FROM live WHERE kind='work'
        UNION ALL SELECT key, value FROM json_each((SELECT value_json FROM history), '$.work')
    ) GROUP BY path ORDER BY views DESC, path LIMIT 5
  ),
  ranking AS (
    SELECT t.path, t.views, t.kind, p.title AS current_title, p.slug,
           (SELECT title FROM page_views WHERE path=t.path ORDER BY day DESC LIMIT 1) AS title
    FROM (SELECT *, 'blog' AS kind FROM blogs UNION ALL SELECT *, 'work' AS kind FROM works) AS t
    LEFT JOIN posts p ON t.path LIKE 'post:%' AND p.id=CAST(substr(t.path,6) AS INTEGER)
      AND t.path='post:'||p.id||':'||p.created_at AND p.status='published' AND p.content_md IS NOT NULL
    ORDER BY t.views DESC, t.path
  )
SELECT articles.*, media.*,
       (SELECT COUNT(*) FROM post_comments) AS total_comments,
       (SELECT COUNT(*) FROM guestbook) AS total_guestbook,
       (SELECT COUNT(*) FROM notes) AS total_notes,
       (SELECT COALESCE(SUM(views), 0) FROM days) AS total_views,
       (SELECT json_group_object(day, views) FROM days WHERE day BETWEEN ? AND ?) AS day_totals,
       (SELECT json_group_array(json_object(
         'kind', kind, 'id', id, 'nickname', nickname, 'preview', preview, 'target', target, 'created_at', created_at
       )) FROM recent) AS activity,
       (SELECT json_group_array(json_object(
         'path', path, 'views', views, 'title', title, 'kind', kind, 'current_title', current_title, 'slug', slug
       )) FROM ranking) AS popular,
       (SELECT value_json FROM site_settings WHERE key='works') AS works_config
FROM articles, media
"""


def stats(conn: sqlite3.Connection, static_posts: dict[str, dict], work_titles: dict[str, str]) -> dict:
    end = today()
    days = [(end - timedelta(days=n)).isoformat() for n in range(29, -1, -1)]
    overview = dict(conn.execute(_STATS, (days[0], days[-1])).fetchone())
    counts = json.loads(overview.pop("day_totals"))
    daily = [{"day": day, "views": counts.get(day, 0)} for day in days]
    recent = json.loads(overview.pop("activity"))
    ranking = json.loads(overview.pop("popular"))
    total_views = overview.pop("total_views")
    config = overview.pop("works_config")
    work_paths = {}
    if any(entry["kind"] == "work" for entry in ranking):
        work_paths = {key: (path, title) for path, (key, title) in _work_map(config, work_titles).items()}

    def entry(row: dict) -> dict:
        path = row["path"]
        title = None
        if row["kind"] == "blog":
            if row["slug"]:
                path = "/blog/read/?slug=" + quote(row["slug"], safe="")
                title = row["current_title"]
            elif path.startswith("/blog/") and path.endswith("/"):
                title = static_posts.get(unquote(path[len("/blog/"):-1]), {}).get("title")
        elif path in work_paths:
            path, title = work_paths[path]
        if title:
            return {"path": path, "title": title, "views": row["views"]}
        # 历史路径若不能确认归属，保留访问量但不跳转到同名的新内容。
        return {"path": None, "title": row["title"], "views": row["views"], "archived": True}

    overview.update(
        today_views=daily[-1]["views"], yesterday_views=daily[-2]["views"],
        week_views=sum(day["views"] for day in daily[-7:]),
        prev_week_views=sum(day["views"] for day in daily[-14:-7]),
    )
    return {
        "total_views": total_views, "daily": daily[-7:], "daily_30": daily, "overview": overview,
        "top_posts": [entry(row) for row in ranking if row["kind"] == "blog"],
        "top_works": [entry(row) for row in ranking if row["kind"] == "work"],
        "recent_activity": recent,
        "generated_at": datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds"),
    }
