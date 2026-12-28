import json
import re
import sqlite3
from collections.abc import Iterator
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import Depends, HTTPException, Request

from .config import Settings
from .models import HAN, Post

# 与前端 words() 一致，一个汉字或一个连续的 ASCII 标识符算一个阅读单位。
_WORDS = re.compile(f"[a-zA-Z0-9_]+|[{HAN}]")


def reading_words(markdown: str) -> int:
    return sum(1 for _ in _WORDS.finditer(markdown))


SCHEMA = """
CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
    summary TEXT NOT NULL, content_md TEXT, category TEXT NOT NULL, tags_json TEXT NOT NULL,
    style_preset TEXT NOT NULL CHECK(style_preset IN ('paper','night','hud','journal')),
    cover TEXT, series TEXT, series_order INTEGER, related_projects_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('draft','published')),
    migrated_from TEXT, original_url TEXT, likes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL, mood TEXT NOT NULL, content TEXT NOT NULL,
    image TEXT, link TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS guestbook (
    id INTEGER PRIMARY KEY AUTOINCREMENT, nickname TEXT NOT NULL, mood TEXT NOT NULL,
    paper_style TEXT NOT NULL CHECK(paper_style IN ('amber','sage','cream')),
    content TEXT NOT NULL, ip_hash TEXT NOT NULL, is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS post_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, post_slug TEXT NOT NULL REFERENCES posts(slug)
        ON UPDATE CASCADE ON DELETE CASCADE,
    nickname TEXT NOT NULL, content TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS page_views (
    path TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('blog','work','page')),
    title TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (path, day)
);
CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS views_by_day ON page_views(day);
CREATE INDEX IF NOT EXISTS published ON posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS published_online ON posts(created_at DESC, id DESC)
    WHERE status='published' AND content_md IS NOT NULL;
CREATE INDEX IF NOT EXISTS conversation ON post_comments(post_slug, id DESC);
CREATE INDEX IF NOT EXISTS pinned ON guestbook(is_pinned DESC, id DESC);
"""


def timestamp() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def next_revision(now: str, previous: str | None) -> str:
    """写锁内推进 UTC 毫秒版本，避免同毫秒写入或时钟回拨复用旧版本。"""
    if previous is None or now > previous:
        return now
    return (datetime.fromisoformat(previous) + timedelta(milliseconds=1)).isoformat(timespec="milliseconds")


def connect(path: Path) -> sqlite3.Connection:
    db = sqlite3.connect(path, timeout=5, check_same_thread=False)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA synchronous=NORMAL")
    return db


def get_db(request: Request) -> Iterator[sqlite3.Connection]:
    with closing(connect(request.app.state.settings.db)) as conn:
        yield conn


DB = Annotated[sqlite3.Connection, Depends(get_db)]


def require(row: sqlite3.Row | None) -> sqlite3.Row:
    if row is None:
        raise HTTPException(404, "内容不存在或尚未公开")
    return row


def as_post(row: sqlite3.Row) -> dict:
    data = dict(row)
    data["tags"] = json.loads(data.pop("tags_json"))
    data["related_projects"] = json.loads(data.pop("related_projects_json"))
    if "content_md" in data:
        data.pop("word_count", None)
        data["is_static"] = data["content_md"] is None
    return data


def public_entry(row: sqlite3.Row) -> dict:
    data = dict(row)
    data.pop("ip_hash", None)
    if "is_pinned" in data:
        data["is_pinned"] = bool(data["is_pinned"])
    return data


def post_values(item: Post) -> dict:
    data = item.model_dump(exclude={"expected_updated_at"})
    data["word_count"] = reading_words(item.content_md)
    for key in ("tags", "related_projects"):
        data[key + "_json"] = json.dumps(data.pop(key), ensure_ascii=False)
    return data


def insert_post(conn: sqlite3.Connection, data: dict) -> None:
    conn.execute("""
        INSERT INTO posts(slug,title,summary,content_md,category,tags_json,style_preset,
            cover,series,series_order,related_projects_json,status,migrated_from,
            original_url,created_at,updated_at,word_count)
        VALUES(:slug,:title,:summary,:content_md,:category,:tags_json,:style_preset,
            :cover,:series,:series_order,:related_projects_json,:status,:migrated_from,
            :original_url,:created_at,:updated_at,:word_count)
        """, data)


def update_post(conn: sqlite3.Connection, old: str, data: dict, *, placeholder_only: bool = False) -> int:
    condition = " AND content_md IS NULL" if placeholder_only else ""
    return conn.execute("""
        UPDATE posts SET slug=:slug, title=:title, summary=:summary, content_md=:content_md, word_count=:word_count,
            category=:category, tags_json=:tags_json, style_preset=:style_preset, cover=:cover,
            series=:series, series_order=:series_order, related_projects_json=:related_projects_json,
            status=:status, migrated_from=:migrated_from, original_url=:original_url,
            created_at=:created_at, updated_at=:updated_at
        WHERE slug=:old""" + condition, {**data, "old": old}).rowcount


def public_post(conn: sqlite3.Connection, slug: str) -> sqlite3.Row:
    return require(conn.execute(
        "SELECT * FROM posts WHERE slug=? AND status='published'", (slug,)
    ).fetchone())


def initialize(settings: Settings) -> dict[str, dict]:
    from .static_posts import registry

    settings.db.parent.mkdir(parents=True, exist_ok=True)
    settings.uploads.mkdir(parents=True, exist_ok=True)
    with closing(connect(settings.db)) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.executescript(SCHEMA)
        # 同一事务内检测、加列和回填。失败时连同新增列一起回滚，重启可安全重试。
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            if "word_count" not in {r["name"] for r in conn.execute("PRAGMA table_info(posts)")}:
                conn.execute("ALTER TABLE posts ADD COLUMN word_count INTEGER NOT NULL DEFAULT 0")
                rows = conn.execute("SELECT id,content_md FROM posts WHERE content_md IS NOT NULL")
                conn.executemany("UPDATE posts SET word_count=? WHERE id=?",
                                 ((reading_words(row["content_md"]), row["id"]) for row in rows))
        # NULL 仅表示由 Astro 提供正文的静态文章，点赞和评论仍使用同一主键。
        entries = registry(settings)
        if entries is None:
            return {}
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            drafts = {row["slug"] for row in conn.execute(
                "SELECT slug FROM posts WHERE status='draft' AND content_md IS NOT NULL"
            )}
            conflicts = [entry["slug"] for entry in entries if entry["slug"] in drafts]
            if conflicts:
                raise ValueError("静态公开文章与在线草稿的 Slug 冲突：" + "、".join(conflicts)
                                 + "。请更改静态文章或草稿的 Slug 后重新部署。")
            conn.execute("UPDATE posts SET status='draft' WHERE content_md IS NULL")
            # 重新同步静态发布日期时保留旧行的修订版本，下一次导入要以它为下限。
            revision = timestamp()
            for item in entries:
                conn.execute("""
                    INSERT INTO posts(slug,title,summary,category,tags_json,style_preset,
                        related_projects_json,status,created_at,updated_at)
                    VALUES(:slug,:title,'','', '[]','paper','[]','published',:date,:revision)
                    ON CONFLICT(slug) DO UPDATE SET title=excluded.title,status='published',
                        created_at=excluded.created_at
                        WHERE posts.content_md IS NULL
                    """, {**item, "revision": revision})
    return {item["slug"]: item for item in entries}
