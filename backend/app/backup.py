"""仅从同一份 SQLite 快照生成数据库与 Markdown，不遍历站点文件目录。"""
from collections.abc import Iterator
from contextlib import closing
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile

from pydantic import TypeAdapter
import yaml

from .db import as_post
from .models import Slug


def backup_dir() -> Iterator[Path]:
    # FastAPI 的 request 级依赖在响应发完或客户端断开之后清理。
    with TemporaryDirectory(prefix="kumoma-backup-") as folder:
        yield Path(folder)


def markdown(post: dict) -> str:
    front = {
        "slug": post["slug"], "title": post["title"], "summary": post["summary"],
        "pubDate": post["created_at"], "updatedDate": post["updated_at"],
        "category": post["category"], "tags": post["tags"], "cover": post["cover"],
        "stylePreset": post["style_preset"], "series": post["series"],
        "seriesOrder": post["series_order"], "relatedProjects": post["related_projects"],
        "migratedFrom": post["migrated_from"], "originalUrl": post["original_url"],
        "status": post["status"], "draft": post["status"] == "draft", "likes": post["likes"],
    }
    header = yaml.safe_dump(
        {k: v for k, v in front.items() if v is not None}, allow_unicode=True, sort_keys=False,
    )
    return f"---\n{header}---\n{post['content_md']}"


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
            rows = snapshot.execute("SELECT * FROM posts WHERE content_md IS NOT NULL ORDER BY slug")
            for row in rows:
                slug = valid_slug.validate_python(row["slug"])
                output.writestr(f"posts/{slug}.md", markdown(as_post(row)))
    return archive
