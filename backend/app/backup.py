"""仅从同一份 SQLite 快照生成数据库、文章与站点配置，不遍历站点文件目录。"""
from collections.abc import Iterator
from contextlib import closing
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from pydantic import TypeAdapter
import yaml

from .db import as_post
from .models import Slug
from .site_settings import SITE_LABELS


def backup_dir() -> Iterator[Path]:
    # FastAPI 的 request 级依赖在响应发完或客户端断开之后清理。
    with TemporaryDirectory(prefix="kumoma-backup-") as folder:
        yield Path(folder)


def markdown(post: dict) -> str:
    front = {
        "slug": post["slug"], "title": post["title"], "summary": post["summary"],
        "pubDate": post["published_at"] or post["created_at"],
        "createdAt": post["created_at"], "updatedDate": post["updated_at"],
        "category": post["category"], "columns": post["columns"], "tags": post["tags"], "cover": post["cover"],
        "stylePreset": post["style_preset"], "series": post["series"],
        "seriesOrder": post["series_order"], "relatedProjects": post["related_projects"],
        "migratedFrom": post["migrated_from"], "originalUrl": post["original_url"],
        "sourcePlatform": post["source_platform"], "sourceId": post["source_id"],
        "status": post["status"], "draft": post["status"] != "published", "likes": post["likes"],
    }
    header = yaml.safe_dump(
        {k: v for k, v in front.items() if v is not None}, allow_unicode=True, sort_keys=False,
    )
    return f"---\n{header}---\n{post['content_md']}"


def markdown_name(slug: str, used: set[str]) -> str:
    # 归档可在 Linux 解压，也可直接用作导入目录，文件名主体仍须是合法的 ≤96 字符 Slug。
    raw = slug.encode("utf-8")
    name = slug + ".md"
    if len(raw) > 252 or re.fullmatch(r"con|prn|aux|nul|com[1-9]|lpt[1-9]", slug) or name in used:
        # 后缀为短横线、16 位十六进制摘要和 .md，占用 20 字节与 17 个 Slug 字符。
        prefix = raw[:255 - 20].decode("utf-8", errors="ignore")[:96 - 17]
        counter = 0
        while True:
            digest = sha256(f"{slug}:{counter}".encode()).hexdigest()[:16]
            name = f"{prefix}-{digest}.md"
            if name not in used:
                break
            counter += 1
    used.add(name)
    return name


def create_backup(conn: sqlite3.Connection, folder: Path) -> Path:
    database = folder / "kumoma.db"
    archive = folder / "backup.zip"
    valid_slug = TypeAdapter(Slug)
    with closing(sqlite3.connect(database)) as snapshot:
        conn.backup(snapshot, pages=256)
        snapshot.row_factory = sqlite3.Row
        # 快照独立可用，不依赖任何 -wal/-shm 旁文件。
        snapshot.execute("PRAGMA journal_mode=DELETE")
        with ZipFile(archive, "w", compression=ZIP_DEFLATED, compresslevel=5) as output:
            output.write(database, "kumoma.db")
            # 排除内部时钟及未来添加的非公开设置。复位后的简历只保留版本，不导出空内容。
            settings = snapshot.execute("""
                SELECT key,value_json FROM site_settings
                WHERE key IN (SELECT value FROM json_each(?)) AND value_json != 'null' ORDER BY key
            """, (json.dumps(list(SITE_LABELS)),))
            for key, value in settings:
                output.writestr(f"site/{key}.json", json.dumps(json.loads(value), ensure_ascii=False, indent=2) + "\n")
            used: set[str] = set()
            rows = snapshot.execute("SELECT * FROM posts WHERE content_md IS NOT NULL ORDER BY slug")
            for row in rows:
                slug = valid_slug.validate_python(row["slug"])
                output.writestr(f"posts/{markdown_name(slug, used)}", markdown(as_post(row)))
    return archive
