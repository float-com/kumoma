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
from .release_target import verify_release

_slug = TypeAdapter(Slug)
_front = re.compile(r"^---\s*?\n([\s\S]*?)\n---[ \t]*(?:\n|$)")
_title = re.compile(r"<title(?:\s[^>]*)?>(.*?)</title\s*>", re.I | re.S)


def work_titles(settings: Settings) -> dict[str, str]:
    """启动时只登记实际构建的详情页。标题缺失时使用已验证的目录名。"""
    dist = settings.manifest.parent if settings.manifest else ROOT.parent / "dist"
    titles = {}
    for page in (dist / "works").glob("*/index.html"):
        if page.parent.name == "view":
            continue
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
            if key.value in ("title", "slug", "category", "summary", "series", "migratedFrom",
                             "sourcePlatform", "sourceId"):
                if isinstance(value, yaml.ScalarNode) and result[key.value] is not None:
                    result[key.value] = value.value
            elif key.value in ("columns", "tags", "relatedProjects") and isinstance(value, yaml.SequenceNode):
                result[key.value] = [self.construct_scalar(item) for item in value.value]
            elif key.value in ("columns", "tags") and isinstance(value, yaml.ScalarNode) and result[key.value] is not None:
                result[key.value] = [value.value] if value.value else []
        return result


def _is_public(meta: dict) -> bool:
    return not meta.get("draft") and meta.get("status", "published") == "published"


def scan_documents(source: Path, problems: list[str]):
    """扫描整个目录并标出冲突双方。调用方在写任何记录前统一检查 problems。"""
    names: dict[str, str] = {}
    slugs: dict[str, str] = {}

    def register(value, file: Path, seen: dict[str, str]):
        slug = static_slug(value, file.name)
        if slug in seen:
            raise ValueError(f"{file.name} 与 {seen[slug]} 的静态文章 Slug 重复：{slug}")
        seen[slug] = file.name
        return slug

    for path in sorted(source.rglob("*")):
        if path.is_file() and path.suffix.lower() == ".md" and (path.parent != source or path.suffix != ".md"):
            problems.append(f"静态博客仅支持单层 *.md 文件，请检查 {path.relative_to(source)}")
    for file in sorted(source.glob("*.md")):
        if file.suffix != ".md" or not file.is_file():
            continue
        try:
            name = register(file.stem.lower(), file, names)
            raw = file.read_text(encoding="utf-8-sig")
            match = _front.match(raw)
            if not match:
                raise ValueError(f"{file.name} 缺少 frontmatter")
            meta = yaml.load(match[1], Loader=_FrontLoader)
            if not isinstance(meta, dict):
                raise ValueError(f"{file.name} 的 YAML 文件头必须是对象")
            slug = register(meta["slug"] if meta.get("slug") is not None else name, file, slugs)
        except (yaml.YAMLError, UnicodeError, TypeError, KeyError):
            problems.append(f"{file.name} 的 UTF-8 或 YAML 文件头无法解析")
            continue
        except ValueError as error:
            problems.append(str(error))
            continue
        if _is_public(meta):
            yield file, slug, meta, raw[match.end():]


def documents(source: Path):
    problems = []
    for _, slug, meta, body in scan_documents(source, problems):
        yield slug, meta, body
    if problems:
        raise ValueError("\n".join(problems))


def registry(settings: Settings) -> list[dict] | None:
    built = ROOT.parent / "dist/static-posts.json"
    if settings.production:
        entries = verify_release(settings.manifest or built, settings.mode, settings.site_url)
    elif settings.manifest:
        entries = json.loads(settings.manifest.read_text("utf-8"))
    elif settings.mode == "personal":
        # 无构建产物时也必须同步空清单，清除旧版静态登记，不动在线正文。
        entries = json.loads(built.read_text("utf-8")) if built.is_file() else []
    elif settings.sources and settings.sources.is_dir():
        entries = [
            {
                "slug": slug, "title": meta["title"], "date": meta["pubDate"],
                "summary": meta.get("summary", ""), "category": meta.get("category", ""),
                "tags": meta.get("tags") or [], "columns": meta.get("columns") or [],
            }
            for slug, meta, _ in documents(settings.sources)
        ]
    else:
        return None
    if not isinstance(entries, list):
        raise ValueError("static-posts.json 必须是文章数组")
    entries = [item for item in entries if not isinstance(item, dict) or _is_public(item)]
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
        category=meta["category"], columns=meta.get("columns") or [],
        tags=meta.get("tags") or [], cover=meta.get("cover"),
        style_preset=meta.get("stylePreset") or "paper", series=meta.get("series"),
        series_order=meta.get("seriesOrder"), related_projects=meta.get("relatedProjects") or [],
        status="published", migrated_from=meta.get("migratedFrom", "Markdown"),
        original_url=meta.get("originalUrl"), source_platform=meta.get("sourcePlatform"),
        source_id=meta.get("sourceId"),
    )
    original = iso_date(meta["pubDate"])
    return {
        **post_values(post),
        "created_at": iso_date(meta["createdAt"]) if "createdAt" in meta else original,
        "published_at": original,
        "updated_at": timestamp(),
    }
