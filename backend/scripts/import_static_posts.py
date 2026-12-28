"""一次性导入公开静态文章，不覆盖已经在线编辑的内容。"""
import argparse
from contextlib import closing
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import ROOT, Settings
from app.db import connect, initialize, insert_post, next_revision, timestamp, update_post
from app.static_posts import documents, imported_post


def import_posts(settings: Settings, source: Path) -> tuple[int, int]:
    if not source.is_dir():
        raise FileNotFoundError(source)
    records = [imported_post(*entry) for entry in documents(source)]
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
                insert_post(conn, data)
            count += 1
    return count, len(records) - count


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT.parent / "src/content/blog")
    added, skipped = import_posts(Settings.load(), parser.parse_args().source)
    print(f"导入 {added} 篇，跳过已存在的 {skipped} 篇。")
