"""RSS 2.0 仅包含公开信息。同一 slug 以在线版本为准。"""
from datetime import UTC, datetime
from email.utils import format_datetime
import json
import re
import sqlite3
from urllib.parse import quote, urlsplit
from xml.etree import ElementTree as ET

from fastapi import HTTPException, Request

from .static_posts import iso_date


def site_origin(request: Request) -> str:
    configured = request.app.state.settings.site_url
    # 协议由 ASGI 提供，代理头只交给 Uvicorn 的受信任代理机制处理。
    value = configured or f"{request.scope['scheme']}://{request.headers.get('host', '')}"
    try:
        parts = urlsplit(value)
        if (parts.scheme in {"http", "https"} and parts.hostname and parts.port != 0
                and parts.path in ("", "/") and not parts.query and not parts.fragment
                and re.fullmatch(r"(?:[a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(?::[0-9]+)?", parts.netloc)
                and not re.search(r"[\x00-\x20\x7f?#]", value)):
            return f"{parts.scheme}://{parts.netloc}"
    except ValueError:
        pass
    raise HTTPException(500 if configured else 400, "请检查站点根地址或请求来源")


def feed_xml(request: Request, conn: sqlite3.Connection) -> bytes:
    origin = site_origin(request)
    # 静态稿也有对应的占位行。先按数据库的公开状态和时间截取，再补齐静态摘要。
    posts = []
    for row in conn.execute("""
        SELECT id,slug,title,summary,category,columns_json,tags_json,COALESCE(published_at,created_at) AS date,
               content_md IS NOT NULL AS online FROM posts WHERE status='published'
        ORDER BY COALESCE(published_at,created_at) DESC, id DESC LIMIT 50
    """):
        if row["online"]:
            posts.append({**dict(row), "tags": json.loads(row["tags_json"]),
                          "columns": json.loads(row["columns_json"])})
        elif source := request.app.state.static_posts.get(row["slug"]):
            posts.append(source)

    root = ET.Element("rss", version="2.0")
    channel = ET.SubElement(root, "channel")

    def add(parent, tag, value):
        # ElementTree 负责 XML 转义，另外移除 XML 1.0 不接受的控制字符。
        ET.SubElement(parent, tag).text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", value)

    add(channel, "title", "云隙 · KUMOMA 技术博客")
    add(channel, "link", origin + "/")
    add(channel, "description", "来自云隙（KUMOMA）的Python、Java、C++ 与独立游戏开发手记。")
    add(channel, "language", "zh-CN")
    for post in posts:
        item = ET.SubElement(channel, "item")
        slug = quote(post["slug"], safe="")
        link = origin + (f"/blog/read/?slug={slug}" if post.get("online") else f"/blog/{slug}/")
        add(item, "title", post["title"])
        add(item, "link", link)
        add(item, "guid", link)
        add(item, "description", post.get("summary") or post["title"])
        published = datetime.fromisoformat(iso_date(post["date"])).astimezone(UTC)
        add(item, "pubDate", format_datetime(published, usegmt=True))
        columns = post.get("columns") or [post.get("category")]
        for category in dict.fromkeys([*columns, *(post.get("tags") or [])]):
            if category:
                add(item, "category", category)
    return ET.tostring(root, encoding="utf-8", xml_declaration=True)
