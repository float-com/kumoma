"""单 worker 进程内的短时频率限制。数据库和限流记录均不存明文 IP。"""
from collections import OrderedDict, deque
from dataclasses import dataclass
import hmac
from ipaddress import IPv6Address, IPv6Network
import math
import re
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request


@dataclass(eq=False, frozen=True, slots=True)
class Reservation:
    # 同一时钟刻度也可能有多次请求，退款按对象身份识别这一笔。
    expires: float


class RateLimiter:
    def __init__(self, capacity: int = 8192):
        if capacity < 1:
            raise ValueError("限流容量必须是正数")
        self.capacity = capacity
        self.events: OrderedDict[tuple, deque[Reservation]] = OrderedDict()
        self.next_sweep = 0.0
        self.lock = Lock()

    def take(self, key: tuple, maximum: int, seconds: int = 60) -> Reservation:
        result = self._reserve(key, maximum, seconds)
        if isinstance(result, int):
            raise HTTPException(429, f"操作过于频繁，请在 {result} 秒后再试", headers={"Retry-After": str(result)})
        return result

    def try_take(self, key: tuple, maximum: int, seconds: int) -> int:
        result = self._reserve(key, maximum, seconds)
        return result if isinstance(result, int) else 0

    def _reserve(self, key: tuple, maximum: int, seconds: int) -> Reservation | int:
        with self.lock:
            now = monotonic()
            # 每个事件存自己的到期时间，短冷却与长冷却可以共用实例。
            if key not in self.events and len(self.events) >= self.capacity:
                if now >= self.next_sweep:
                    self.next_sweep = now + 1
                    expired = [k for k, times in self.events.items() if not times or times[-1].expires <= now]
                    for stale in expired:
                        del self.events[stale]
                if len(self.events) >= self.capacity:
                    self.events.popitem(last=False)
            bucket = self.events.setdefault(key, deque())
            self.events.move_to_end(key)
            while bucket and bucket[0].expires <= now:
                bucket.popleft()
            if len(bucket) >= maximum:
                return max(1, math.ceil(bucket[0].expires - now))
            reservation = Reservation(now + seconds)
            bucket.append(reservation)
            return reservation

    def refund(self, key: tuple, reservation: Reservation) -> None:
        with self.lock:
            bucket = self.events.get(key)
            if bucket and reservation in bucket:
                bucket.remove(reservation)
                if not bucket:
                    del self.events[key]

    def clear(self, key: tuple):
        with self.lock:
            self.events.pop(key, None)


def ip_hash(request: Request) -> str:
    # 只信任 Uvicorn 从受信任的反向代理解析出来的客户端地址。
    address = request.client.host if request.client else "unknown"
    if ":" in address:
        try:
            ip = IPv6Address(address)
            address = str(ip.ipv4_mapped or IPv6Network((ip, 64), strict=False))
        except ValueError:
            pass  # 非 IP 的本地测试客户端沿用原始标识。
    secret = request.app.state.settings.visitor_key.encode()
    return hmac.digest(secret, b"visitor:" + address.encode(), "sha256").hex()


def limit(request: Request, action: str, maximum: int, slug: str = "") -> str:
    visitor = ip_hash(request)
    request.app.state.limiter.take((action, visitor, slug), maximum)
    return visitor


def like_visitor(request: Request) -> str:
    # 浏览器独立标识只用于点赞归属。限流仍按 IP，避免同一出口的访客互相撤赞。
    visitor = request.headers.get("x-like-visitor")
    if visitor is None:
        return ip_hash(request)
    if not re.fullmatch(r"[a-f0-9]{32}", visitor):
        raise HTTPException(400, "点赞标识无效")
    secret = request.app.state.settings.visitor_key.encode()
    return hmac.digest(secret, b"like:" + visitor.encode(), "sha256").hex()


def make_delete_token(kind: str, row_id: int, created_at: str, secret: str) -> str:
    payload = f"kumoma:withdraw:v1:{kind}:{row_id}:{created_at}".encode()
    return hmac.digest(secret.encode(), payload, "sha256").hex()


def verify_delete_token(token: str, kind: str, row_id: int, created_at: str, secret: str) -> bool:
    expected = make_delete_token(kind, row_id, created_at, secret)
    return token.isascii() and hmac.compare_digest(token, expected)
