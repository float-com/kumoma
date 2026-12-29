"""公开配置的加载、静态模板兜底与媒体引用。只处理显式列出的配置键。"""
from collections.abc import Iterator
import json
import secrets
import sqlite3
from typing import Literal
from uuid import NAMESPACE_URL, uuid5

from fastapi import HTTPException

from .db import next_revision
from .media import MediaStorage, managed_links
from .models import AssetsUpdate, ColumnsUpdate, ResumeUpdate, Work, WorksUpdate

SiteKey = Literal["resume", "works", "assets", "columns"]
SITE_LABELS = {"resume": "简历", "works": "作品集", "assets": "素材库", "columns": "专栏书架", "now": "补给站近况"}
_MODELS = {"resume": ResumeUpdate, "assets": AssetsUpdate, "works": WorksUpdate, "columns": ColumnsUpdate}


def _legacy_id(slug: str) -> str:
    # 旧库读取不写盘。详情、列表和计数在首次保存前使用相同身份，新建作品绝不复用此规则。
    return "w_" + uuid5(NAMESPACE_URL, "kumoma:legacy:" + slug).hex[:16]


def stored_works(data: dict | None) -> WorksUpdate:
    raw = dict(data or {"items": []})
    if raw.get("featured_slug") and raw.get("featured_slug") == raw.get("secondary_slug"):
        raw["secondary_slug"] = ""
    works = WorksUpdate.model_validate(raw)
    for work in works.items:
        if not work.id:
            work.id = _legacy_id(work.slug)
    return works


def _sync_projects(conn: sqlite3.Connection, changes: dict[str, str], now: str) -> dict[str, int]:
    """同一事务内一次映射，支持多个标识互换。撤下时仅解除关联，不删除项目经历或文章。"""
    counts = {"resume": 0, "posts": 0}
    if not changes:
        return counts
    row = conn.execute("SELECT value_json,updated_at FROM site_settings WHERE key='resume'").fetchone()
    resume = json.loads(row["value_json"]) if row else None
    if resume:
        for entry in resume.get("experiences", []):
            slug = entry.get("project_slug")
            if slug in changes:
                entry["project_slug"] = changes[slug]
                counts["resume"] += 1
        if counts["resume"]:
            conn.execute("UPDATE site_settings SET value_json=?,updated_at=? WHERE key='resume'",
                         (json.dumps(resume, ensure_ascii=False), next_revision(now, row["updated_at"])))
    updates = []
    for post in conn.execute("SELECT id,related_projects_json,updated_at FROM posts WHERE related_projects_json!='[]'"):
        before = json.loads(post["related_projects_json"])
        if not any(slug in changes for slug in before):
            continue
        after = list(dict.fromkeys(new for slug in before if (new := changes.get(slug, slug))))
        if after != before:
            updates.append((json.dumps(after, ensure_ascii=False), next_revision(now, post["updated_at"]), post["id"]))
    conn.executemany("UPDATE posts SET related_projects_json=?,updated_at=? WHERE id=?", updates)
    counts["posts"] = len(updates)
    return counts


def prepare_works(conn: sqlite3.Connection, works: WorksUpdate, previous: dict | None, now: str) -> dict[str, int]:
    old = stored_works(previous)
    prior = {item.slug: item.id for item in old.items}
    claimed = {item.id for item in works.items if item.id}
    for item in works.items:
        if item.id:
            if item.id not in prior.values() and conn.execute(
                "SELECT 1 FROM page_views WHERE path=? LIMIT 1", ("work:" + item.id,)
            ).fetchone():
                raise HTTPException(409, "该作品 ID 已归档，请重新新建作品。")
            continue
        # 兼容没有 id 字段的旧客户端。新编辑器显式提交 null 表示全新作品。
        existing = prior.get(item.slug) if "id" not in item.model_fields_set else None
        if existing and existing not in claimed:
            item.id = existing
        else:
            item.id = "w_" + secrets.token_hex(8)
            while item.id in claimed or item.id in prior.values():
                item.id = "w_" + secrets.token_hex(8)
        claimed.add(item.id)
    current = {item.id: item.slug for item in works.items}
    changes = {slug: current.get(identity, "") for slug, identity in prior.items() if current.get(identity) != slug}
    for field in ("featured_slug", "secondary_slug"):
        slug = getattr(works, field)
        # 只跟随本栏沿用的旧推荐。另一栏显式选中的内置作品，以及在线接管的同名作品，保留新选择。
        if slug == getattr(old, field) and slug in changes and slug not in current.values():
            slug = changes[slug]
            setattr(works, field, slug)
        if slug in works.hidden_static_slugs and slug not in current.values():
            raise HTTPException(422, "已隐藏的示例作品不能设为首页推荐")
    if works.featured_slug and works.featured_slug == works.secondary_slug:
        raise HTTPException(422, "主推作品与第二推荐位不能相同")
    return _sync_projects(conn, changes, now)


def read_setting(conn: sqlite3.Connection, key: SiteKey) -> dict:
    row = conn.execute("SELECT value_json,updated_at FROM site_settings WHERE key=?", (key,)).fetchone()
    if row is None or row["value_json"] == "null":
        # 简历复位时保留修订号，防止旧标签页覆盖复位操作。首次访问仍只需 configured。
        if key == "resume":
            return {"configured": False, **({"updated_at": row["updated_at"]} if row else {})}
        empty = _MODELS[key](items=[])
        return {"configured": False, **empty.model_dump(), "updated_at": None}
    data = (stored_works(json.loads(row["value_json"])) if key == "works"
            else _MODELS[key].model_validate_json(row["value_json"]))
    return {"configured": True, **data.model_dump(mode="json"), "updated_at": row["updated_at"]}


def online_work(conn: sqlite3.Connection, slug: str) -> dict | None:
    row = conn.execute("""
        SELECT entry.value FROM site_settings s, json_each(s.value_json, '$.items') entry
        WHERE s.key='works' AND json_extract(entry.value, '$.slug')=? LIMIT 1
    """, (slug,)).fetchone()
    if not row:
        return None
    work = Work.model_validate_json(row["value"])
    work.id = work.id or _legacy_id(work.slug)
    return work.model_dump(mode="json")


def _media_links(key: str, data: dict) -> Iterator[str | None]:
    if key == "resume":
        yield data.get("pdf_url")
        yield (data.get("meta") or {}).get("github")
        for award in data.get("awards", []):
            yield award.get("certificate_image")
        for entry in data.get("experiences", []):
            yield entry.get("demo_url")
            yield entry.get("source_url")
    elif key == "works":
        for work in data.get("items", []):
            for field in ("cover", "video_url", "download", "url", "source_url"):
                yield work.get(field)
            for shot in work.get("screenshots", []):
                yield shot.get("src")
    elif key == "assets":
        for asset in data.get("items", []):
            yield asset.get("image")
            yield asset.get("file")
    elif key == "columns":
        for column in data.get("items", []):
            yield column.get("cover")


def setting_media(key: str, data: dict | None, storage: MediaStorage) -> set[str]:
    return managed_links(_media_links(key, data or {}), storage)


def media_settings(conn: sqlite3.Connection, url: str, storage: MediaStorage) -> list[str]:
    used = set()
    rows = conn.execute("SELECT key,value_json FROM site_settings WHERE key IN (SELECT value FROM json_each(?))",
                        (json.dumps(list(_MODELS)),))
    for key, raw in rows:
        if url in setting_media(key, json.loads(raw), storage):
            used.add(key)
    return [label for key, label in SITE_LABELS.items() if key in used]
