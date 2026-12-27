"""单 worker 进程内的短时频率限制。数据库和限流记录均不存明文 IP。"""
from collections import OrderedDict, deque
import hmac
import math
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request


class RateLimiter:
    def __init__(self, capacity: int = 8192):
        if capacity < 1:
            raise ValueError("限流容量必须是正数")
        self.capacity = capacity
        self.events: OrderedDict[tuple, deque] = OrderedDict()
        self.lock = Lock()

    def take(self, key: tuple, maximum: int, seconds: int = 60):
        wait = self.try_take(key, maximum, seconds)
        if wait:
            raise HTTPException(429, f"操作过于频繁，请在 {wait} 秒后再试", headers={"Retry-After": str(wait)})

    def try_take(self, key: tuple, maximum: int, seconds: int) -> int:
        with self.lock:
            now = monotonic()
            # 每个事件存自己的到期时间，短冷却与长冷却可以共用实例。
            if key not in self.events and len(self.events) >= self.capacity:
                expired = [k for k, times in self.events.items() if not times or times[-1] <= now]
                for stale in expired:
                    del self.events[stale]
                if len(self.events) >= self.capacity:
                    self.events.popitem(last=False)
            bucket = self.events.setdefault(key, deque())
            self.events.move_to_end(key)
            while bucket and bucket[0] <= now:
                bucket.popleft()
            if len(bucket) >= maximum:
                return max(1, math.ceil(bucket[0] - now))
            bucket.append(now + seconds)
            return 0

    def clear(self, key: tuple):
        with self.lock:
            self.events.pop(key, None)


def ip_hash(request: Request) -> str:
    # 只信任 Uvicorn 从受信任的反向代理解析出来的客户端地址。
    address = request.client.host if request.client else "unknown"
    secret = request.app.state.settings.secret.encode()
    return hmac.digest(secret, b"visitor:" + address.encode(), "sha256").hex()


def limit(request: Request, action: str, maximum: int, slug: str = "") -> str:
    visitor = ip_hash(request)
    request.app.state.limiter.take((action, visitor, slug), maximum)
    return visitor
