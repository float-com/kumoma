"""部署环境读取 Astro 的公开文章清单。本地直接读取 Markdown 的 frontmatter。"""
from datetime import UTC, datetime
import json
from pathlib import Path

import yaml

from .config import ROOT, Settings
from .db import post_values
from .models import Post


def iso_date(value) -> str:
    moment = datetime.fromisoformat(str(value))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).isoformat(timespec="milliseconds")


def documents(source: Path):
    for file in sorted(source.rglob("*.md")):
        raw = file.read_text(encoding="utf-8-sig")
        if not raw.startswith("---\n") or "\n---\n" not in raw[4:]:
            raise ValueError(f"缺少 frontmatter: {file.name}")
        front, body = raw[4:].split("\n---\n", 1)
        meta = yaml.safe_load(front)
        if meta.get("draft"):
            continue
        yield file.stem.lower(), meta, body


def registry(settings: Settings) -> list[dict] | None:
    if settings.manifest:
        return json.loads(settings.manifest.read_text("utf-8"))
    if settings.sources and settings.sources.is_dir():
        return [
            {
                "slug": slug, "title": meta["title"], "date": iso_date(meta["pubDate"]),
                "summary": meta.get("summary", ""), "category": meta.get("category", ""),
                "tags": meta.get("tags", []),
            }
            for slug, meta, _ in documents(settings.sources)
        ]
    built = ROOT.parent / "dist/static-posts.json"
    if settings.production and built.exists():
        return json.loads(built.read_text("utf-8"))
    return None


def imported_post(slug: str, meta: dict, markdown: str) -> dict:
    post = Post(
        slug=slug, title=meta["title"], summary=meta["summary"], content_md=markdown,
        category=meta["category"], tags=meta["tags"], cover=meta.get("cover"),
        style_preset=meta.get("stylePreset", "paper"), series=meta.get("series"),
        series_order=meta.get("seriesOrder"), related_projects=meta.get("relatedProjects", []),
        status="published", migrated_from=meta.get("migratedFrom", "Markdown"),
        original_url=meta.get("originalUrl"),
    )
    return {
        **post_values(post),
        "created_at": iso_date(meta["pubDate"]),
        "updated_at": iso_date(meta.get("updatedDate", meta["pubDate"])),
    }
