from datetime import date, datetime, timedelta, timezone
import os
import sqlite3
from pathlib import Path

from fastapi import Request

from .models import PageView
from .security import ip_hash


def memory_mb() -> float | None:
    """当前进程工作集或常驻内存。无法读取时保留空值，避免将未知量显示为零。"""
    try:
        if os.name == "nt":
            import ctypes as ct
            from ctypes import wintypes as wt

            class Counters(ct.Structure):
                _fields_ = [("cb", wt.DWORD), ("faults", wt.DWORD)] + [
                    (field, ct.c_size_t) for field in (
                        "peak", "working", "peak_paged", "paged", "peak_nonpaged",
                        "nonpaged", "pagefile", "peak_pagefile",
                    )
                ]

            current = ct.windll.kernel32.GetCurrentProcess
            current.restype = wt.HANDLE
            read = ct.windll.psapi.GetProcessMemoryInfo
            read.argtypes = [wt.HANDLE, ct.POINTER(Counters), wt.DWORD]
            stats = Counters()
            stats.cb = ct.sizeof(stats)
            if not read(current(), ct.byref(stats), stats.cb):
                return None
            size = stats.working
        else:
            pages = int(Path("/proc/self/statm").read_text().split()[1])
            size = pages * os.sysconf("SC_PAGE_SIZE")
        return round(size / 1024**2, 1)
    except (OSError, ValueError, IndexError, AttributeError):
        return None


def today() -> date:
    return datetime.now(timezone(timedelta(hours=8))).date()


def record_view(request: Request, conn: sqlite3.Connection, view: PageView) -> bool:
    visitor = ip_hash(request)
    limiter = request.app.state.view_limits
    if limiter.try_take(("views", visitor), 120, 60):
        return False
    key = (visitor, view.path)
    if limiter.try_take(key, 1, 600):
        return False
    try:
        with conn:
            conn.execute("""
                INSERT INTO page_views(path,day,kind,title,views) VALUES(?,?,?,?,1)
                ON CONFLICT(path,day) DO UPDATE SET views=page_views.views+1,title=excluded.title
            """, (view.path, today().isoformat(), view.kind, view.title))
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
