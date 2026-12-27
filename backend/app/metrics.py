from datetime import date, datetime, timedelta, timezone
import os
import sqlite3
from pathlib import Path
from urllib.parse import unquote

from fastapi import Request

from .models import PAGE_TITLES, PageView
from .security import ip_hash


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


def record_view(request: Request, conn: sqlite3.Connection, view: PageView) -> bool:
    visitor = ip_hash(request)
    limiter = request.app.state.view_limits
    if limiter.try_take(("views", visitor), 120, 60):
        return False
    if view.kind == "blog":
        slug = unquote(view.path.removeprefix("/blog/read/?slug=").removeprefix("/blog/").removesuffix("/"))
        post = conn.execute("SELECT title FROM posts WHERE slug=? AND status='published'", (slug,)).fetchone()
        if not post:
            return False
        title = post["title"]
    elif view.kind == "page":
        title = PAGE_TITLES[view.path]
    else:
        # 部署时只接收已有静态作品。独立 API 无静态目录时也沿用首次登记的非空标题。
        manifest = request.app.state.settings.manifest
        if manifest:
            works = manifest.parent / "works"
            slug = unquote(view.path.removeprefix("/works/").removesuffix("/"))
            if works.is_dir() and not (works / slug / "index.html").is_file():
                return False
        title = view.title
    key = (visitor, view.path)
    if limiter.try_take(key, 1, 600):
        return False
    try:
        with conn:
            conn.execute("""
                INSERT INTO page_views(path,day,kind,title,views)
                VALUES(:path, :day, :kind, COALESCE(
                    (SELECT title FROM page_views WHERE :kind='work' AND kind='work'
                     AND path=:path AND title<>'' ORDER BY day DESC LIMIT 1), :title
                ), 1)
                ON CONFLICT(path,day) DO UPDATE SET views=page_views.views+1, title=excluded.title
            """, {"path": view.path, "day": today().isoformat(), "kind": view.kind, "title": title})
    except sqlite3.Error:
        limiter.clear(key)
        raise
    return True


def stats(conn: sqlite3.Connection) -> dict:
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
        return [dict(r) for r in rows]

    end = today()
    days = [(end - timedelta(days=n)).isoformat() for n in range(6, -1, -1)]
    with conn:
        conn.execute("BEGIN")
        counts = dict(conn.execute("""
            SELECT day, SUM(views) FROM page_views WHERE day BETWEEN ? AND ? GROUP BY day
        """, (days[0], days[-1])))
        return {
            "total_views": conn.execute("SELECT COALESCE(SUM(views), 0) FROM page_views").fetchone()[0],
            "daily": [{"day": day, "views": counts.get(day, 0)} for day in days],
            "top_posts": popular("blog"),
            "top_works": popular("work"),
        }
