"""可选的留言通知。URL 仅从服务端配置读取，日志不记录地址、请求体或响应内容。"""
import asyncio
from functools import cache
from ipaddress import ip_address, IPv6Address, IPv6Network
import json
import logging
import re
import socket
import ssl
from urllib.parse import quote, urlsplit

from fastapi import BackgroundTasks

log = logging.getLogger(__name__)
TIMEOUT = 3
GLOBAL_V6 = IPv6Network("2000::/3")


def public_address(value: str) -> bool:
    address = ip_address(value)
    if not address.is_global or address.is_multicast or address.is_reserved:
        return False
    if isinstance(address, IPv6Address):
        # 排除带作用域标识、隧道地址和内嵌 IPv4 的特殊地址。
        return (address in GLOBAL_V6 and not address.scope_id
                and address.sixtofour is None and address.teredo is None)
    return True


@cache
def tls_context() -> ssl.SSLContext:
    return ssl.create_default_context()


async def send(url: str, payload: dict) -> None:
    loop = asyncio.get_running_loop()
    deadline = loop.time() + TIMEOUT
    parts = urlsplit(url)
    host = parts.hostname
    if (parts.scheme not in {"https", "http"} or not host or parts.username is not None
            or parts.fragment or re.search(r"[\x00-\x20\x7f\\]", url)
            or not re.fullmatch(r"[a-zA-Z0-9.:-]+", host) or parts.netloc.endswith(":") or parts.port == 0):
        raise ValueError("通知地址无效")
    secure = parts.scheme == "https"
    port = parts.port or (443 if secure else 80)
    addresses = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not addresses or not all(public_address(record[4][0]) for record in addresses):
        raise ValueError("仅允许公网通知地址")

    # 直接连接已校验的数字地址，同时使用原始域名作 TLS 校验和 Host，不跟随重定向。
    context = await asyncio.to_thread(tls_context) if secure else None
    candidates = list(dict.fromkeys(record[4][0] for record in addresses))
    for i, address in enumerate(candidates):
        remaining = deadline - loop.time()
        if remaining <= 0:
            raise TimeoutError
        try:
            # 将剩余建连预算分给候选地址，慢首选不能占用整段通知时限。
            async with asyncio.timeout(remaining / (len(candidates) - i)):
                reader, writer = await asyncio.open_connection(
                    address, port, flags=socket.AI_NUMERICHOST, limit=4096,
                    ssl=context, server_hostname=host if secure else None,
                )
            break
        except OSError:
            if i == len(candidates) - 1:
                raise
    # 一旦建连成功，写入、读取或响应状态异常都不再换地址重发。
    try:
        path = quote(parts.path or "/", safe="/%:@-._~!$&'()*+,;=")
        if parts.query:
            path += "?" + quote(parts.query, safe="/%?:@-._~!$&'()*+,;=")
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers = (
            f"POST {path} HTTP/1.1\r\nHost: {parts.netloc}\r\n"
            "Content-Type: application/json; charset=utf-8\r\nConnection: close\r\n"
            f"Content-Length: {len(body)}\r\n\r\n"
        )
        writer.write(headers.encode("ascii") + body)
        await writer.drain()
        if not re.match(rb"HTTP/1\.[01] 2[0-9]{2}\b", await reader.readline()):
            raise OSError("通知未被接收")
    finally:
        writer.close()


async def deliver(url: str, payload: dict) -> None:
    try:
        async with asyncio.timeout(TIMEOUT):
            await send(url, payload)
    except Exception as exc:
        log.warning("留言通知发送失败（%s）", type(exc).__name__)


def schedule(tasks: BackgroundTasks, url: str, entry: dict, title: str) -> None:
    if url:
        tasks.add_task(deliver, url, {
            "title": title, "nickname": entry["nickname"],
            "summary": " ".join(entry["content"].split())[:120], "time": entry["created_at"],
        })
