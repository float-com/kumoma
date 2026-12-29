"""在线作品集、素材库与简历共享站点配置表，所有数据均在临时目录中。"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from io import BytesIO
import json
from pathlib import Path
import secrets
from tempfile import TemporaryDirectory
from threading import Barrier
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

from app.auth import token
from app.config import Settings
from app.db import connect

with patch("app.config.dotenv_values", return_value={}):
    from app.main import create_app


RESUME = {
    "sample": False, "name": "示例姓名", "headline": "后端开发", "intro": "个人简介",
    "meta": {"location": "杭州", "status": "在读", "email": "test@example.org", "github": "https://github.com/"},
    "pdf_url": "/uploads/summary.pdf",
    "education": [{"school": "大学", "period": "2025", "degree": "本科", "focus": "算法"}],
    "awards": [{"title": "程序设计", "year": "2025", "result": "一等奖", "tone": "gold",
                "emblem": "medal", "certificate_image": "/uploads/proof.png"}],
    "skill_groups": [{"title": "后端", "skills": [{"name": "Python", "level": "熟练"}]}],
    "experiences": [{"title": "云", "role": "开发", "period": "2026", "stack": ["Python"],
                     "summary": "实例", "highlights": ["演示"], "project_slug": "云",
                     "demo_url": "/demo/", "source_url": "https://example.org/code"}],
    "timeline": [{"year": "2026", "event": "项目上线"}],
}
WORK = {
    "slug": "云", "kind": "ai", "kind_label": "AI 应用", "name": "云端演示", "subtitle": "在线工具",
    "summary": "分类演示", "cover": "/uploads/cover.png", "screenshots": [{"src": "/uploads/a.jpg", "alt": "预览"}],
    "tags": ["实验"], "frontend": ["JS"], "backend": ["Python"], "highlights": [["接口", "快速响应"]],
    "review": "复盘", "version": "1.0", "engine": "FastAPI", "url": "/demo/",
    "source_url": "https://example.org/source", "download": "/uploads/demo.pdf",
    "video_url": "/uploads/demo.mp4", "bilibili_bvid": "BV1ab23Cd",
    "demo_credentials": {"username": "visitor", "password": "demo-only"},
}
ASSET = {"id": "image", "name": "配图", "category": "手绘", "image": "/uploads/image.png",
         "format": "PNG", "size": "24×24", "license": "免费下载", "file": "/uploads/image.png"}
WORKS = {"items": [WORK], "featured_slug": "云", "secondary_slug": "tea-ledger", "hidden_static_slugs": ["xiaohutao"]}
ASSETS = {"items": [ASSET], "hidden_static_ids": ["music"]}
CASES = {"resume": RESUME, "works": WORKS, "assets": ASSETS}


class SiteSettings(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.settings = Settings(password="", secret=secrets.token_urlsafe(48),
                                 db=root / "mock.db", uploads=root / "uploads")
        self.client = self.enterContext(TestClient(create_app(self.settings)))
        self.admin = {"Authorization": "Bearer " + token(self.settings.secret)["access_token"]}

    def put(self, name, body, expected=200):
        response = self.client.put("/api/studio/" + name, headers=self.admin, json=body)
        self.assertEqual(response.status_code, expected, response.text)
        return response.json()

    def get(self, name):
        response = self.client.get("/api/" + name)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["cache-control"], "no-store")
        return response.json()

    def test_empty_template_and_authenticated_writes(self):
        self.assertEqual(self.get("resume"), {"configured": False})
        self.assertEqual(self.get("works"), {"configured": False, "updated_at": None, "items": [],
                                            "featured_slug": "", "secondary_slug": "", "hidden_static_slugs": []})
        self.assertEqual(self.get("assets"), {"configured": False, "updated_at": None, "items": [],
                                             "hidden_static_ids": []})
        for key, data in CASES.items():
            self.assertEqual(self.client.put("/api/studio/" + key, json=data).status_code, 401)
        for slug in ("missing", "view", "tea-ledger"):
            self.assertEqual(self.client.get("/api/works/" + slug).status_code, 404)
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM site_settings").fetchone()[0], 0)

    def test_configured_roundtrip_order_defaults_and_restart(self):
        for key, data in CASES.items():
            saved = self.put(key, {**data, "expected_updated_at": None})
            if key == "works":
                identity = saved["items"][0]["id"]
                self.assertRegex(identity, "^w_[0-9a-f]{16}$")
                data = dict(data, items=[dict(WORK, id=identity)])
            self.assertEqual(saved, {**data, "updated_at": saved["updated_at"], "configured": True})
            self.assertEqual(self.get(key), saved)
        self.assertEqual(self.get("works/云"), dict(WORK, id=identity))
        with TestClient(create_app(self.settings)) as restarted:
            for key in CASES:
                self.assertEqual(restarted.get("/api/" + key).json(), self.get(key))
        portfolio = self.put("works", {"items": [dict(WORK, slug="music", video_url=None), WORK],
                                      "featured_slug": None, "hidden_static_slugs": ["x", "x"]})
        self.assertEqual([x["slug"] for x in portfolio["items"]], ["music", "云"])
        self.assertEqual(portfolio["hidden_static_slugs"], ["x"])
        self.assertEqual(portfolio["featured_slug"], "")
        self.assertEqual(self.get("works/music")["video_url"], "")
        self.assertEqual(self.put("resume", {"name": "匿名", "pdf_url": None})["pdf_url"], "")
        with closing(connect(self.settings.db)) as db:
            self.assertEqual({r[0] for r in db.execute("SELECT key FROM site_settings")}, set(CASES))

    def test_concurrent_create_and_update_have_one_winner_per_revision(self):
        for key, data in CASES.items():
            revision = None
            for _ in range(2):
                barrier = Barrier(2)

                def save(_):
                    barrier.wait(timeout=5)
                    return self.client.put("/api/studio/" + key, headers=self.admin,
                                           json={**data, "expected_updated_at": revision})

                with patch("app.routes.studio.timestamp", return_value="2025-01-01T00:00:00.000+00:00"), \
                        ThreadPoolExecutor(max_workers=2) as pool:
                    saved, stale = sorted(pool.map(save, range(2)), key=lambda x: x.status_code)
                self.assertEqual((saved.status_code, stale.status_code), (200, 409))
                self.assertEqual(self.get(key), saved.json())
                self.assertGreater(saved.json()["updated_at"], revision or "")
                revision = saved.json()["updated_at"]

    def test_reset_removes_resume_and_blocks_stale_writes(self):
        version = self.put("resume", {**RESUME, "expected_updated_at": None})["updated_at"]
        for invalid in ({"reset": 1}, {"reset": False}, {"reset": "true"}, {"reset": True, "name": "混用"}):
            self.put("resume", invalid, 422)
        self.put("resume", {"reset": True, "expected_updated_at": None}, 409)
        empty = self.put("resume", {"reset": True, "expected_updated_at": version})
        self.assertEqual(empty, {"configured": False, "updated_at": empty["updated_at"]})
        self.assertGreater(empty["updated_at"], version)
        self.assertEqual(self.get("resume"), empty)
        with closing(connect(self.settings.db)) as db:
            self.assertIsNone(json.loads(db.execute("SELECT value_json FROM site_settings WHERE key='resume'").fetchone()[0]))
        for old in (None, version):
            self.put("resume", {**RESUME, "expected_updated_at": old}, 409)
        with self.backup() as archive:
            self.assertNotIn("site/resume.json", archive.namelist())
        self.assertTrue(self.put("resume", {**RESUME, "expected_updated_at": empty["updated_at"]})["configured"])

    def test_resume_nested_validation_and_link_checks(self):
        for fields in [
            {"name": " "}, {"name": 123}, {"name": "字" * 81}, {"sample": True}, {"sample": 0},
            {"unknown": True}, {"meta": {"email": "a@b"}}, {"meta": {"github": "javascript:x"}},
            {"pdf_url": "//example.org/a.pdf"}, {"awards": [{"title": "奖项", "certificate_image": "data:image/x"}]},
            {"awards": [{"title": "奖项", "tone": "pink"}]}, {"education": [{"school": "学校", "extra": True}]},
            {"skill_groups": [{"title": "语言", "skills": [{"name": "C", "level": "无"}]}]},
            {"experiences": [{"title": "工具", "project_slug": "view"}]},
            {"experiences": [{"title": "工具", "source_url": "https://a:b@example.org/"}]},
            {"experiences": [{"title": "工具", "demo_url": "file:///a"}]},
            {"timeline": [{"year": 2026, "event": "文字"}]},
        ]:
            self.put("resume", {**RESUME, **fields}, 422)
        self.assertEqual(self.get("resume"), {"configured": False})

    def test_work_strict_items_limits_reserved_slug_and_links(self):
        for fields in [
            {"slug": "view"}, {"slug": "a/b"}, {"slug": "a" * 97}, {"kind": "unknown"},
            {"kind": "custom", "kind_label": ""}, {"kind_label": "新" * 21}, {"extra": 1},
            {"cover": ""}, {"cover": "//evil.invalid/path"}, {"screenshots": [{"src": "data:image/png,bad"}]},
            {"highlights": [["未配对"]]}, {"highlights": [["要点", 2]]}, {"tags": [""]},
            {"demo_credentials": {"username": "演示", "password": "demo", "unknown": 1}},
            {"url": "https://bad:99999/a"}, {"source_url": "javascript:x"}, {"download": "file:///a"},
            {"bilibili_bvid": " BVx"}, {"bilibili_bvid": "BV"}, {"bilibili_bvid": "BV1&autoplay"},
            {"video_url": "/unsafe/x.mp4"}, {"video_url": "/videos/../x.mp4"},
            {"video_url": "/uploads/%2e%2e/x.mp4"}, {"video_url": "https://cdn.example.org/a b.mp4"},
            {"video_url": "https://user@example.org/t.mp4"}, {"video_url": "https://a.test/x.svg"},
            {"video_url": "http://a.test/x.mp4"},
        ]:
            self.put("works", {"items": [{**WORK, **fields}]}, 422)
        self.put("works", {"items": [WORK, WORK]}, 422)
        self.put("works", {"items": [], "featured_slug": "view"}, 422)
        items = [dict(WORK, slug=f"work-{i}", kind="custom", video_url="https://cdn.test/x.webm?a=1")
                 for i in range(61)]
        self.put("works", {"items": items}, 422)
        self.assertEqual(len(self.put("works", {"items": items[:60]})["items"]), 60)

    def test_asset_strict_items_order_and_limits(self):
        for fields in [{"id": ""}, {"id": "../escape"}, {"name": " "}, {"license": "收费"},
                       {"category": " "}, {"image": "javascript:x"}, {"file": "//invalid"}, {"size": 12},
                       {"format": "x" * 41}, {"extra": "bad"}]:
            self.put("assets", {"items": [{**ASSET, **fields}]}, 422)
        self.put("assets", {"items": [ASSET, ASSET]}, 422)
        items = [dict(ASSET, id=f"audio-{i}", file="/uploads/sample.ogg", category="音频") for i in range(201)]
        self.put("assets", {"items": items}, 422)
        self.assertEqual(self.put("assets", {"items": items[:200]})["items"], items[:200])

    def test_direct_video_pdf_urls_require_correct_path_and_preserve_queries(self):
        for invalid in ("https://cdn.test/%00bad", "https://cdn.test/../bad", "/uploads/%2e%2e/a",
                        "/uploads/a%20b", "/uploads/a%5Cb", "/uploads/%09", "/uploads/%ff", "/uploads/%Z1",
                        "http://example.org/file", "https://user@cdn.test/file"):
            self.put("works", {"items": [dict(WORK, video_url=invalid + ".mp4")]}, 422)
            self.put("resume", {"name": "样例", "pdf_url": invalid + ".pdf"}, 422)
        self.put("resume", {"name": "样例", "pdf_url": "/files/cv.txt?name=a.pdf"}, 422)
        for video in ("/videos/示例.mp4?ts=42", "/uploads/demo.webm?v=1#t=5", "https://cdn.test/x.MP4?a=b%2Bc"):
            self.put("works", {"items": [dict(WORK, video_url=video)]})
            self.assertEqual(self.get("works/云")["video_url"], video)
        for pdf in ("/files/原版.pdf", "https://cdn.test/pdf/1.PDF?download=1"):
            self.put("resume", {"name": "样例", "pdf_url": pdf})
            self.assertEqual(self.get("resume")["pdf_url"], pdf)

    def test_uploaded_urls_roundtrip_and_referenced_files_remain_readable(self):
        for name, kind, ext, mime, raw, field in [
            ("resume", "pdf", ".pdf", "application/pdf", b"%PDF-1.5", "pdf_url"),
            ("works", "video", ".mp4", "video/mp4", b"\0\0\0\x18ftypisom", "video_url"),
            ("assets", "audio", ".ogg", "audio/ogg", b"OggS", "file"),
        ]:
            uploaded = self.client.post("/api/studio/upload/file", params={"kind": kind, "filename": "demo" + ext},
                                        headers={**self.admin, "Content-Type": mime}, content=raw)
            self.assertEqual(uploaded.status_code, 201, uploaded.text)
            item = uploaded.json()
            if name == "resume":
                self.put(name, {**RESUME, field: item["url"]})
                saved = self.get(name)[field]
            else:
                self.put(name, {"items": [{**CASES[name]["items"][0], field: item["url"]}]})
                saved = self.get(name)["items"][0][field]
            self.assertIsInstance(saved, str)
            self.assertEqual(saved, item["url"])
            blocked = self.client.delete(f"/api/studio/media/{item['id']}", headers=self.admin,
                                         params={"expected_url": saved})
            self.assertEqual(blocked.status_code, 409)
            self.assertEqual(blocked.json()["detail"]["code"], "MEDIA_IN_USE")
            response = self.client.get(saved)
            self.assertEqual((response.headers["content-type"], response.content), (mime, raw))

    def test_work_paths_use_current_title_and_ignore_unknown_or_hidden_items(self):
        manifest = self.settings.db.with_name("static-posts.json")
        manifest.write_text("[]", encoding="utf8")
        for slug in ("view", "xiaohutao", "tea-ledger"):
            page = manifest.parent / "works" / slug / "index.html"
            page.parent.mkdir(parents=True)
            page.write_text("<title>静态作品</title>", encoding="utf8")
        self.put("works", WORKS)
        with TestClient(create_app(replace(self.settings, manifest=manifest))) as client:
            def visit(path):
                return client.post("/api/metrics/view", json={"kind": "work", "path": path, "title": "伪造标题"})

            self.assertTrue(visit("/works/view/?slug=云").json()["counted"])
            self.assertFalse(visit("/works/view/?slug=%E4%BA%91").json()["counted"])
            self.assertFalse(visit("/works/view/?slug=missing").json()["counted"])
            self.assertFalse(visit("/works/xiaohutao/").json()["counted"])
            self.assertFalse(visit("/works/云/").json()["counted"])
            for path in ("/works/view/", "/works/view/?slug=view", "/works/view/?slug=a&preview=1"):
                self.assertEqual(visit(path).status_code, 422)
            self.put("works", {"items": [dict(WORK, name="新版", kind="game", subtitle="游戏")]})
            top = client.get("/api/studio/stats", headers=self.admin).json()["top_works"]
            self.assertEqual(top, [{"path": "/works/view/?slug=%E4%BA%91", "title": "新版 · 游戏", "views": 1}])
            self.put("works", {"items": []})
            self.assertEqual(client.get("/api/works/云").status_code, 404)
            self.assertEqual(client.get("/api/studio/stats", headers=self.admin).json()["top_works"], [
                {"path": None, "title": WORK["name"], "views": 1, "archived": True}])
            self.assertTrue(visit("/works/xiaohutao/").json()["counted"])

    def test_media_references_cover_every_site_field_and_preserve_legacy_detail(self):
        shared, pdf, proof, shot, video, download, picture, audio = [
            f"/uploads/202601/{i:032x}.{ext}" for i, ext in enumerate("png pdf png jpg mp4 pdf png ogg".split())
        ]
        refs = {shared: ["简历", "作品集", "素材库"], pdf: ["简历"], proof: ["简历"], shot: ["作品集"],
                video: ["作品集"], download: ["作品集"], picture: ["素材库"], audio: ["素材库"]}
        with closing(connect(self.settings.db)) as db, db:
            db.executemany("INSERT INTO media_assets(filename,url,mime_type,size_bytes,created_at) "
                           "VALUES('test',?,'application/octet-stream',10,'2026-01-01')", ((url,) for url in refs))
        self.put("resume", {**RESUME, "pdf_url": pdf, "awards": [dict(RESUME["awards"][0], certificate_image=proof),
                                                              {"title": "奖", "certificate_image": shared}]})
        self.put("works", dict(WORKS, items=[dict(WORK, cover=shared, screenshots=[{"src": shot}],
                                                   download=download, video_url=video)]))
        self.put("assets", {"items": [dict(ASSET, image=shared + "?small=1", file=audio),
                                      dict(ASSET, id="pic", image=picture, file="")]})
        post = {"slug": "demo", "title": "共享图片", "status": "private", "cover": shared}
        self.assertEqual(self.client.post("/api/studio/posts", headers=self.admin, json=post).status_code, 201)
        note = self.client.post("/api/studio/notes", headers=self.admin, json={"content": "微动态", "image": shared})
        self.assertEqual(note.status_code, 201)
        with patch.object(self.client.app.state.media_storage, "delete") as storage:
            for i, (url, expected) in enumerate(refs.items(), 1):
                result = self.client.delete(f"/api/studio/media/{i}", headers=self.admin, params={"expected_url": url})
                self.assertEqual(result.status_code, 409, result.text)
                detail = result.json()["detail"]
                self.assertEqual(detail["code"], "MEDIA_IN_USE")
                self.assertEqual(detail["settings"], expected)
                self.assertEqual(detail["notes"], [note.json()["id"]] if url == shared else [])
                self.assertEqual(len(detail["posts"]), int(url == shared))
            storage.assert_not_called()
            path = "/api/studio/media/1"
            old = self.client.delete(path, headers=self.admin, params={"expected_url": "old", "force": True})
            self.assertEqual(old.status_code, 409)
            self.assertEqual(self.client.delete(path, headers=self.admin, params={"force": True}).status_code, 204)
            storage.assert_called_once_with(shared)

    def backup(self):
        data = self.client.get("/api/studio/backup.zip", headers=self.admin)
        self.assertEqual(data.status_code, 200)
        return ZipFile(BytesIO(data.content))

    def test_backup_exports_only_configured_sections_from_same_snapshot(self):
        now = {"focus": "开发", "progress": 20, "game": "游戏", "gameProgress": 10, "anime": "动画", "stars": 3}
        payloads = {**CASES, "now": now}
        for name, data in payloads.items():
            saved = self.put("site-now" if name == "now" else name, {**data, "expected_updated_at": None})
            if name == "works":
                payloads[name] = dict(data, items=[dict(WORK, id=saved["items"][0]["id"])])
        with closing(connect(self.settings.db)) as db, db:
            db.execute("INSERT INTO site_settings VALUES('post_clock','17','2026-01-01')")
        with self.backup() as archive:
            self.assertEqual(set(archive.namelist()), {"kumoma.db", *(f"site/{k}.json" for k in payloads)})
            file = self.settings.db.with_name("restored.db")
            file.write_bytes(archive.read("kumoma.db"))
            with closing(connect(file)) as db:
                for key, data in payloads.items():
                    raw = archive.read(f"site/{key}.json").decode()
                    self.assertIn("\n  ", raw)
                    record = db.execute("SELECT value_json FROM site_settings WHERE key=?", (key,)).fetchone()
                    self.assertEqual(json.loads(raw), json.loads(record[0]))
                    self.assertEqual(json.loads(raw), data)
