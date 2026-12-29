"""一次性导入公开静态文章，不覆盖已经在线编辑的内容。"""
import argparse
from contextlib import closing
from pathlib import Path
import sys

from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import ROOT, Settings
from app.db import connect, initialize, insert_post, next_revision, timestamp, update_post
from app.static_posts import imported_post, scan_documents


def import_posts(settings: Settings, source: Path) -> tuple[int, int]:
    if not source.is_dir():
        raise FileNotFoundError(source)
    records, problems = [], []
    for file, slug, meta, body in scan_documents(source, problems):
        try:
            records.append(imported_post(slug, meta, body))
        except ValidationError as error:
            fields = [str(e["loc"][0]) if e["loc"] else "正文" for e in error.errors()]
            problems.append(f"{file.name} 的字段不符合要求：{'、'.join(fields)}")
        except KeyError as error:
            problems.append(f"{file.name} 的文件头缺少 {error.args[0]}")
        except (ValueError, TypeError, OverflowError):
            problems.append(f"{file.name} 的 pubDate 或文件头格式不正确")
    if problems:
        raise ValueError(
            "静态导入预检失败，未写入数据库。\n" + "\n".join(problems) +
            "\n此脚本仅用于静态文章迁移，包含在线保留名 read 的备份请使用整库 SQLite（kumoma.db）恢复，"
            "或移除/改名该文件后再批量迁移静态稿。文件名和文件头的 slug 均不能是 read。"
        )
    initialize(settings)
    count = 0
    with closing(connect(settings.db)) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        for data in records:
            # 只把尚未转在线的占位行升级为正文，在线稿即使同名也绝不回填。
            row = conn.execute(
                "SELECT updated_at, content_md IS NULL AS placeholder FROM posts WHERE slug=?", (data["slug"],)
            ).fetchone()
            if row and not row["placeholder"]:
                continue
            data["updated_at"] = next_revision(timestamp(), row["updated_at"] if row else None)
            if row:
                update_post(conn, data["slug"], data, placeholder_only=True)
            else:
                insert_post(conn, data, imported=True)
            count += 1
    return count, len(records) - count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT.parent / "src/content/blog")
    try:
        added, skipped = import_posts(Settings.load(), parser.parse_args().source)
    except ValueError as error:
        parser.exit(1, f"{error}\n")
    print(f"导入 {added} 篇，跳过已存在的 {skipped} 篇。")
