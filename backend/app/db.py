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


_POSTS_TABLE = """
CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
    summary TEXT NOT NULL, content_md TEXT, category TEXT NOT NULL, tags_json TEXT NOT NULL,
    style_preset TEXT NOT NULL CHECK(style_preset IN ('paper','night','hud','journal')),
    cover TEXT, series TEXT, series_order INTEGER, related_projects_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('draft','published','private')),
    migrated_from TEXT, original_url TEXT, likes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, published_at TEXT,
    word_count INTEGER NOT NULL DEFAULT 0, columns_json TEXT NOT NULL DEFAULT '[]',
    source_platform TEXT, source_id TEXT
);
"""
_TABLES = _POSTS_TABLE + """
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
CREATE TABLE IF NOT EXISTS post_likes (
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    post_created_at TEXT NOT NULL, visitor_hash TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (post_id, post_created_at, visitor_hash)
) WITHOUT ROWID;
-- 静态文章认领、恢复或校正日期仍是同一行。物理删除则由外键清理旧点赞。
CREATE TRIGGER IF NOT EXISTS sync_like_creation AFTER UPDATE OF created_at ON posts
WHEN OLD.created_at <> NEW.created_at BEGIN
    UPDATE post_likes SET post_created_at=NEW.created_at
    WHERE post_id=OLD.id AND post_created_at=OLD.created_at;
END;
CREATE TABLE IF NOT EXISTS media_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, created_at TEXT NOT NULL,
    deleting INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS page_views (
    path TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('blog','work','page')),
    title TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (path, day)
);
CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS views_daily_counts ON page_views(day, views);
CREATE INDEX IF NOT EXISTS media_sizes ON media_assets(size_bytes);
CREATE INDEX IF NOT EXISTS conversation ON post_comments(post_slug, id DESC);
CREATE INDEX IF NOT EXISTS pinned ON guestbook(is_pinned DESC, id DESC);
CREATE INDEX IF NOT EXISTS recent_comments ON post_comments(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS recent_papers ON guestbook(created_at DESC, id DESC);
"""

# 每 15 秒读榜单时只汇总最新一天与已结算的计数。旧库首次打开或新的一天首次
# 写入时生成一份内部摘要，updated_at 是不包含在摘要内的第一天。小库直接读明细。
# 不复制标题、访客信息或正文，导出的公开配置也不包含此键。
_VIEW_HISTORY = """
INSERT INTO site_settings(key, value_json, updated_at)
SELECT 'views_history_v1', json_object(
  'days', (SELECT json_group_object(day, n) FROM
      (SELECT day, SUM(views) n FROM page_views WHERE day < :cutoff GROUP BY day)),
  'blog', (SELECT json_group_object(path, n) FROM
      (SELECT path, SUM(views) n FROM page_views WHERE day < :cutoff AND kind='blog' GROUP BY path)),
  'work', (SELECT json_group_object(path, n) FROM
      (SELECT path, SUM(views) n FROM page_views WHERE day < :cutoff AND kind='work' GROUP BY path))
), :cutoff
WHERE EXISTS (SELECT 1 FROM page_views WHERE day < :cutoff LIMIT 1 OFFSET 511)
ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at;
"""

# 快照与写入原子生效。补录、修订、删除已结算日期时，直接丢弃派生值，读端回退到全量明细。
_VIEW_TRIGGERS = f"""
CREATE TRIGGER IF NOT EXISTS views_rollover_v1 BEFORE INSERT ON page_views
WHEN NEW.day > (SELECT MAX(day) FROM page_views)
BEGIN
    {_VIEW_HISTORY.replace(':cutoff', 'NEW.day')}
END;
""" + "".join(f"""
CREATE TRIGGER IF NOT EXISTS views_invalidate_{op}_v1 AFTER {op} ON page_views
WHEN {day} < (SELECT updated_at FROM site_settings WHERE key='views_history_v1')
BEGIN
    DELETE FROM site_settings WHERE key='views_history_v1';
END;
""" for op, day in (("insert", "NEW.day"), ("delete", "OLD.day"), ("update", "MIN(OLD.day, NEW.day)")))

_POST_INDEXES = (
    """CREATE INDEX IF NOT EXISTS post_activity ON posts(status, likes)
       WHERE status != 'draft' OR content_md IS NOT NULL""",
    "CREATE INDEX IF NOT EXISTS published ON posts(status, created_at DESC)",
    """CREATE INDEX IF NOT EXISTS published_online
       ON posts(COALESCE(published_at,created_at) DESC, id DESC)
       WHERE status='published' AND content_md IS NOT NULL""",
    """CREATE UNIQUE INDEX IF NOT EXISTS posts_source_identity
       ON posts(source_platform, source_id)
       WHERE source_platform IS NOT NULL AND source_id IS NOT NULL""",
)
SCHEMA = _TABLES + ";\n".join(_POST_INDEXES) + ";"


def timestamp() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


def next_revision(now: str, previous: str | None) -> str:
    """写锁内推进 UTC 毫秒版本，避免同毫秒写入或时钟回拨复用旧版本。"""
    if previous is None or now > previous:
        return now
    return (datetime.fromisoformat(previous) + timedelta(milliseconds=1)).isoformat(timespec="milliseconds")


def remember_post_clock(conn: sqlite3.Connection, stamp: str, retired_id: int = 0) -> None:
    # 同一事务记录在线时间上界和已物理删除的最大行号。value_json 是单个 JSON 整数。
    conn.execute("""
        INSERT INTO site_settings(key,value_json,updated_at) VALUES('post_clock',?,?)
        ON CONFLICT(key) DO UPDATE SET
            value_json=MAX(CAST(site_settings.value_json AS INTEGER), CAST(excluded.value_json AS INTEGER)),
            updated_at=MAX(site_settings.updated_at, excluded.updated_at)
    """, (retired_id, stamp))


def next_source_id(conn: sqlite3.Connection) -> int:
    # 导入稿不能改写原日期。两份同日发表的来源即使前一篇已删除，也必须分配不同的 ID。
    return conn.execute("""
        SELECT MAX(COALESCE((SELECT MAX(id) FROM posts),0),
                   COALESCE((SELECT CAST(value_json AS INTEGER) FROM site_settings WHERE key='post_clock'),0)) + 1
    """).fetchone()[0]


def post_time(conn: sqlite3.Connection, now: str) -> str:
    """在写锁内递增在线建稿和首发时间。删稿或重启后也不能重用同一毫秒。"""
    row = conn.execute("SELECT updated_at FROM site_settings WHERE key='post_clock'").fetchone()
    stamp = next_revision(now, row[0] if row else None)
    # 旧库及导入稿保留源日期，避开相同时间，但不让未来的源日期推迟今天的新稿。
    while conn.execute("SELECT 1 FROM posts WHERE created_at=? LIMIT 1", (stamp,)).fetchone():
        stamp = next_revision(stamp, stamp)
    remember_post_clock(conn, stamp)
    return stamp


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
    for key in ("columns", "tags", "related_projects"):
        if key + "_json" in data:
            data[key] = json.loads(data.pop(key + "_json"))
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
    for key in ("columns", "tags", "related_projects"):
        data[key + "_json"] = json.dumps(data.pop(key), ensure_ascii=False)
    return data


def insert_post(conn: sqlite3.Connection, data: dict, *, imported: bool = False) -> None:
    conn.execute("""
        INSERT INTO posts(id,slug,title,summary,content_md,category,tags_json,style_preset,
            cover,series,series_order,related_projects_json,status,migrated_from,
            original_url,created_at,updated_at,published_at,word_count,columns_json,source_platform,source_id)
        VALUES(:id,:slug,:title,:summary,:content_md,:category,:tags_json,:style_preset,
            :cover,:series,:series_order,:related_projects_json,:status,:migrated_from,
            :original_url,:created_at,:updated_at,:published_at,:word_count,:columns_json,:source_platform,:source_id)
        """, {**data, "id": next_source_id(conn) if imported else None})


def update_post(conn: sqlite3.Connection, old: str, data: dict, *, placeholder_only: bool = False) -> int:
    condition = " AND content_md IS NULL" if placeholder_only else ""
    return conn.execute("""
        UPDATE posts SET slug=:slug, title=:title, summary=:summary, content_md=:content_md, word_count=:word_count,
            category=:category, columns_json=:columns_json, tags_json=:tags_json, style_preset=:style_preset, cover=:cover,
            series=:series, series_order=:series_order, related_projects_json=:related_projects_json,
            status=:status, migrated_from=:migrated_from, original_url=:original_url,
            source_platform=:source_platform, source_id=:source_id,
            created_at=:created_at, updated_at=:updated_at, published_at=:published_at
        WHERE slug=:old""" + condition, {**data, "old": old}).rowcount


def public_post(conn: sqlite3.Connection, slug: str) -> sqlite3.Row:
    return require(conn.execute(
        "SELECT * FROM posts WHERE slug=? AND status='published'", (slug,)
    ).fetchone())


def _migrate_posts(conn: sqlite3.Connection) -> None:
    columns = {r["name"] for r in conn.execute("PRAGMA table_info(posts)")}
    if "word_count" not in columns:
        conn.execute("ALTER TABLE posts ADD COLUMN word_count INTEGER NOT NULL DEFAULT 0")
        rows = conn.execute("SELECT id,content_md FROM posts WHERE content_md IS NOT NULL")
        conn.executemany("UPDATE posts SET word_count=? WHERE id=?",
                         ((reading_words(row["content_md"]), row["id"]) for row in rows))
        columns.add("word_count")
    if "published_at" not in columns:
        conn.execute("ALTER TABLE posts ADD COLUMN published_at TEXT")
        conn.execute("UPDATE posts SET published_at=created_at WHERE status='published'")
        conn.execute("DROP INDEX IF EXISTS published_online")
        columns.add("published_at")

    definition = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='posts'").fetchone()[0]
    backfill = {
        "columns_json": "CASE WHEN category NOT IN ('', '未分类') THEN json_array(category) ELSE '[]' END",
        "source_platform": "NULL",
        "source_id": "NULL",
    }
    if "'private'" not in definition or not columns.issuperset(backfill):
        # SQLite 不能原地修改 CHECK。新表名固定，复制列名只取自本程序定义的新表。
        extra_schema = conn.execute("""
            SELECT sql FROM sqlite_master WHERE tbl_name='posts' AND type IN ('index','trigger')
              AND sql IS NOT NULL AND name NOT IN ('published','published_online','posts_source_identity')
        """).fetchall()
        conn.execute(_POSTS_TABLE.replace("IF NOT EXISTS posts", "posts_v2"))
        target = [row["name"] for row in conn.execute("PRAGMA table_info(posts_v2)")]
        if columns.difference(target):
            raise ValueError("posts 表含有未识别的字段，已停止迁移以保护数据")
        select = ", ".join(name if name in columns else backfill[name] for name in target)
        conn.execute(f"INSERT INTO posts_v2 SELECT {select} FROM posts")
        conn.execute("DROP TABLE posts")
        conn.execute("ALTER TABLE posts_v2 RENAME TO posts")
        for row in extra_schema:
            conn.execute(row["sql"])
    for statement in _POST_INDEXES:
        conn.execute(statement)


def _ensure_schema(conn: sqlite3.Connection) -> None:
    # foreign_keys 只能在事务外切换，避免重建 posts 时级联删除评论。executescript 会先提交，
    # 所以把 BEGIN 放在脚本内部，表、索引、旧数据和外键验证作为一个事务一起提交或撤销。
    conn.execute("PRAGMA foreign_keys=OFF")
    try:
        with conn:
            conn.executescript("BEGIN IMMEDIATE;\n" + _TABLES + _VIEW_TRIGGERS)
            # 新的日期覆盖索引已经包含旧索引的首列。旧库不必维护两份日期索引。
            conn.execute("DROP INDEX IF EXISTS views_by_day")
            cutoff = conn.execute("SELECT MAX(day) FROM page_views").fetchone()[0]
            if cutoff and not conn.execute("SELECT 1 FROM site_settings WHERE key='views_history_v1'").fetchone():
                conn.execute(_VIEW_HISTORY, {"cutoff": cutoff})
            _migrate_posts(conn)
            if "deleting" not in {row["name"] for row in conn.execute("PRAGMA table_info(media_assets)")}:
                conn.execute("ALTER TABLE media_assets ADD COLUMN deleting INTEGER NOT NULL DEFAULT 0")
            if conn.execute("PRAGMA foreign_key_check").fetchone() is not None:
                raise sqlite3.IntegrityError("存在无效外键，数据库升级已回滚")
    finally:
        conn.execute("PRAGMA foreign_keys=ON")


def initialize(settings: Settings) -> dict[str, dict]:
    from .static_posts import registry

    # 包与目标不一致时，在创建目录、打开 SQLite 或变更旧登记前中止。
    entries = registry(settings)
    settings.db.parent.mkdir(parents=True, exist_ok=True)
    settings.uploads.mkdir(parents=True, exist_ok=True)
    with closing(connect(settings.db)) as conn:
        conn.execute("PRAGMA journal_mode=WAL")
        _ensure_schema(conn)
        # NULL 仅表示由 Astro 提供正文的静态文章，点赞和评论仍使用同一主键。
        if entries is None:
            return {}
        with conn:
            conn.execute("BEGIN IMMEDIATE")
            hidden = {row["slug"] for row in conn.execute(
                "SELECT slug FROM posts WHERE status IN ('draft','private') AND content_md IS NOT NULL"
            )}
            conflicts = [entry["slug"] for entry in entries if entry["slug"] in hidden]
            if conflicts:
                raise ValueError("静态公开文章与在线草稿或私密文章的 Slug 冲突：" + "、".join(conflicts)
                                 + "。请更改静态文章或在线文章的 Slug 后重新部署。")
            conn.execute("UPDATE posts SET status='draft' WHERE content_md IS NULL")
            # 重新同步静态发布日期时保留旧行的修订版本，下一次导入要以它为下限。
            revision = timestamp()
            first_id = next_source_id(conn)
            for offset, item in enumerate(entries):
                conn.execute("""
                    INSERT INTO posts(id,slug,title,summary,category,tags_json,style_preset,
                        related_projects_json,status,created_at,updated_at,published_at)
                    VALUES(:id,:slug,:title,'','', '[]','paper','[]','published',:date,:revision,:date)
                    ON CONFLICT(slug) DO UPDATE SET title=excluded.title,status='published',
                        created_at=excluded.created_at, published_at=excluded.published_at
                        WHERE posts.content_md IS NULL
                    """, {**item, "revision": revision, "id": first_id + offset})
    return {item["slug"]: item for item in entries}
