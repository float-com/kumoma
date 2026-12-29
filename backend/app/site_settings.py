"""公开配置的加载、静态模板兜底与媒体引用。只处理显式列出的配置键。"""
from collections.abc import Iterator
import json
import sqlite3
from typing import Literal

from .models import AssetsUpdate, ResumeUpdate, Work, WorksUpdate

SiteKey = Literal["resume", "works", "assets"]
SITE_LABELS = {"resume": "简历", "works": "作品集", "assets": "素材库", "now": "补给站近况"}
_MODELS = {"resume": ResumeUpdate, "works": WorksUpdate, "assets": AssetsUpdate}


def read_setting(conn: sqlite3.Connection, key: SiteKey) -> dict:
    row = conn.execute("SELECT value_json,updated_at FROM site_settings WHERE key=?", (key,)).fetchone()
    if row is None or row["value_json"] == "null":
        # 简历复位时保留修订号，防止旧标签页覆盖复位操作。首次访问仍只需 configured。
        if key == "resume":
            return {"configured": False, **({"updated_at": row["updated_at"]} if row else {})}
        empty = WorksUpdate(items=[]) if key == "works" else AssetsUpdate(items=[])
        return {"configured": False, **empty.model_dump(), "updated_at": None}
    data = _MODELS[key].model_validate_json(row["value_json"])
    return {"configured": True, **data.model_dump(mode="json"), "updated_at": row["updated_at"]}


def online_work(conn: sqlite3.Connection, slug: str) -> dict | None:
    row = conn.execute("""
        SELECT entry.value FROM site_settings s, json_each(s.value_json, '$.items') entry
        WHERE s.key='works' AND json_extract(entry.value, '$.slug')=? LIMIT 1
    """, (slug,)).fetchone()
    return Work.model_validate_json(row["value"]).model_dump(mode="json") if row else None


def _media_links(key: str, data: dict) -> Iterator[str | None]:
    if key == "resume":
        yield data.get("pdf_url")
        for award in data.get("awards", []):
            yield award.get("certificate_image")
    elif key == "works":
        for work in data.get("items", []):
            for field in ("cover", "video_url", "download"):
                yield work.get(field)
            for shot in work.get("screenshots", []):
                yield shot.get("src")
    elif key == "assets":
        for asset in data.get("items", []):
            yield asset.get("image")
            yield asset.get("file")


def media_settings(conn: sqlite3.Connection, url: str) -> list[str]:
    used = set()
    rows = conn.execute("SELECT key,value_json FROM site_settings WHERE key IN ('resume','works','assets')")
    for key, raw in rows:
        data = json.loads(raw)
        if data and any(link and link.partition("#")[0].partition("?")[0] == url for link in _media_links(key, data)):
            used.add(key)
    return [label for key, label in SITE_LABELS.items() if key in used]
