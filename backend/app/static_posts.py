"""部署环境读取 Astro 的公开文章清单。本地直接读取 Markdown 的 frontmatter。"""
from datetime import UTC, datetime
from html import unescape
import json
from pathlib import Path
import re

from pydantic import TypeAdapter, ValidationError
import yaml

from .config import ROOT, Settings
from .db import post_values, timestamp
from .models import Post, Slug

_slug = TypeAdapter(Slug)
_front = re.compile(r"^---\s*?\n([\s\S]*?)\n---[ \t]*(?:\n|$)")
_title = re.compile(r"<title(?:\s[^>]*)?>(.*?)</title\s*>", re.I | re.S)


def work_titles(settings: Settings) -> dict[str, str]:
    """启动时只登记实际构建的详情页。标题缺失时使用已验证的目录名。"""
    dist = settings.manifest.parent if settings.manifest else ROOT.parent / "dist"
    titles = {}
    for page in (dist / "works").glob("*/index.html"):
        try:
            slug = _slug.validate_python(page.parent.name)
            with page.open(encoding="utf-8") as file:
                match = _title.search(file.read(65536))
        except (OSError, UnicodeError, ValidationError):
            continue
        title = " ".join(unescape(match[1]).split()).removesuffix(" · 云隙 · KUMOMA") if match else ""
        titles[slug] = title[:180] or slug
    return titles


def iso_date(value) -> str:
    moment = datetime.fromisoformat(str(value))
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).isoformat(timespec="milliseconds")


def static_slug(value, source: str, seen: set[str] | None = None) -> str:
    try:
        slug = _slug.validate_python(value)
    except ValidationError:
        raise ValueError(f"{source} 的静态文章 Slug 不合法") from None
    if slug == "read":
        raise ValueError(f"{source} 与保留的在线阅读器路由 /blog/read/ 冲突")
    if seen is not None:
        if slug in seen:
            raise ValueError(f"{source} 的静态文章 Slug 重复：{slug}")
        seen.add(slug)
    return slug


class _FrontLoader(yaml.SafeLoader):
    """字符串字段读取原始字面量，避免 YAML 1.1 把 ON、no、007 等变成布尔或数字。"""

    def construct_mapping(self, node, deep=False):
        # 仅改变文本字段的解析。draft、seriesOrder 等仍使用 SafeLoader 的类型规则。
        result = super().construct_mapping(node, deep=True)
        for key, value in node.value:
            if key.value in ("title", "slug", "category", "summary", "series", "migratedFrom"):
                if isinstance(value, yaml.ScalarNode) and result[key.value] is not None:
                    result[key.value] = value.value
            elif key.value in ("tags", "relatedProjects") and isinstance(value, yaml.SequenceNode):
                result[key.value] = [self.construct_scalar(item) for item in value.value]
            elif key.value == "tags" and isinstance(value, yaml.ScalarNode) and result["tags"] is not None:
                result["tags"] = [value.value] if value.value else []
        return result


def documents(source: Path):
    # 先检查整棵目录中是否有非法来源。实际读取与 Astro 一样仅限第一层。
    for path in source.rglob("*"):
        if path.is_file() and path.suffix.lower() == ".md" and (path.parent != source or path.suffix != ".md"):
            raise ValueError(f"静态博客仅支持单层 *.md 文件，请检查 {path.relative_to(source)}")
    names, slugs = set(), set()
    for file in sorted(source.glob("*.md")):
        name = static_slug(file.stem.lower(), file.name, names)
        raw = file.read_text(encoding="utf-8-sig")
        match = _front.match(raw)
        if not match:
            raise ValueError(f"缺少 frontmatter: {file.name}")
        meta = yaml.load(match[1], Loader=_FrontLoader)
        if not isinstance(meta, dict):
            raise ValueError(f"{file.name} 的 YAML 文件头必须是对象")
        slug = static_slug(meta.get("slug") if meta.get("slug") is not None else name, file.name, slugs)
        if not meta.get("draft"):
            yield slug, meta, raw[match.end():]


def registry(settings: Settings) -> list[dict] | None:
    built = ROOT.parent / "dist/static-posts.json"
    if settings.manifest:
        entries = json.loads(settings.manifest.read_text("utf-8"))
    elif settings.sources and settings.sources.is_dir():
        entries = [
            {
                "slug": slug, "title": meta["title"], "date": meta["pubDate"],
                "summary": meta.get("summary", ""), "category": meta.get("category", ""),
                "tags": meta.get("tags") or [],
            }
            for slug, meta, _ in documents(settings.sources)
        ]
    elif settings.production and built.exists():
        entries = json.loads(built.read_text("utf-8"))
    else:
        return None
    if not isinstance(entries, list):
        raise ValueError("static-posts.json 必须是文章数组")
    seen: set[str] = set()
    for i, item in enumerate(entries):
        source = f"static-posts.json[{i}]"
        if not isinstance(item, dict) or not isinstance(item.get("title"), str) or not item["title"].strip():
            raise ValueError(f"{source} 缺少文章标题")
        static_slug(item.get("slug"), source, seen)
        item["date"] = iso_date(item.get("date"))
        item["tags"] = item.get("tags") or []
    return entries


def imported_post(slug: str, meta: dict, markdown: str) -> dict:
    post = Post(
        slug=slug, title=meta["title"], summary=meta["summary"], content_md=markdown,
        category=meta["category"], tags=meta.get("tags") or [], cover=meta.get("cover"),
        style_preset=meta.get("stylePreset") or "paper", series=meta.get("series"),
        series_order=meta.get("seriesOrder"), related_projects=meta.get("relatedProjects") or [],
        status="published", migrated_from=meta.get("migratedFrom", "Markdown"),
        original_url=meta.get("originalUrl"),
    )
    return {
        **post_values(post),
        "created_at": iso_date(meta["pubDate"]),
        "updated_at": timestamp(),
    }
