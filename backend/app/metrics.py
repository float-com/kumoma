import os
from pathlib import Path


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
