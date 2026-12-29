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
    works = stored_works(json.loads(row[0]) if row else None)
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


def stats(conn: sqlite3.Connection, static_posts: dict[str, dict], work_titles: dict[str, str]) -> dict:
    def entry(row: sqlite3.Row, kind: str) -> dict:
        path = row["path"]
        title = None
        if kind == "blog" and path.startswith("post:"):
            post_id, _, created_at = path[5:].partition(":")
            current = conn.execute("""
                SELECT title,slug FROM posts WHERE id=? AND created_at=?
                AND status='published' AND content_md IS NOT NULL
            """, (post_id, created_at)).fetchone()
            if current:
                path = "/blog/read/?slug=" + quote(current["slug"], safe="")
                title = current["title"]
        elif kind == "blog" and path.startswith("/blog/") and path.endswith("/"):
            slug = unquote(path[len("/blog/"):-1])
            title = static_posts.get(slug, {}).get("title")
        elif kind == "work" and path in work_paths:
            path, title = work_paths[path]
        if title:
            return {"path": path, "title": title, "views": row["views"]}
        # 旧的在线路径不能证明属于当前同名文章或作品，保留计数但不生成误导链接。
        return {"path": None, "title": row["title"], "views": row["views"], "archived": True}

    def popular(kind: str) -> list[dict]:
        rows = conn.execute("""
            WITH top AS (
                SELECT path, SUM(views) AS views, MAX(day) AS last_day
                FROM page_views WHERE kind=? GROUP BY path ORDER BY views DESC, path LIMIT 5
            )
            SELECT top.path, v.title, top.views FROM top JOIN page_views v
                ON top.path=v.path AND top.last_day=v.day
            ORDER BY top.views DESC, top.path
        """, (kind,))
        return [entry(r, kind) for r in rows]

    end = today()
    days = [(end - timedelta(days=n)).isoformat() for n in range(6, -1, -1)]
    with conn:
        conn.execute("BEGIN")
        work_paths = {identity: (path, title) for path, (identity, title) in _work_paths(conn, work_titles).items()}
        counts = dict(conn.execute("""
            SELECT day, SUM(views) FROM page_views WHERE day BETWEEN ? AND ? GROUP BY day
        """, (days[0], days[-1])))
        return {
            "total_views": conn.execute("SELECT COALESCE(SUM(views), 0) FROM page_views").fetchone()[0],
            "daily": [{"day": day, "views": counts.get(day, 0)} for day in days],
            "top_posts": popular("blog"),
            "top_works": popular("work"),
        }
