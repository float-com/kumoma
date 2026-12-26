import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from email.utils import parsedate_to_datetime
from io import BytesIO
import json
from pathlib import Path
import secrets
import sqlite3
import tempfile
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from fastapi import HTTPException
from fastapi.testclient import TestClient
import jwt
import yaml
from PIL import Image, features

from app.auth import hash_password, verify_password
from app.config import Settings
from app.db import connect
from app.main import create_app
from app.media import MAX_SIZE, CosMediaStorage, LocalMediaStorage
from app import webhook
from scripts.import_static_posts import import_posts

POST = {"title": "云影", "slug": "cloud", "content_md": "    fn main() {}\n\n## 暖茶\n",
        "status": "published", "category": "开发", "tags": ["Rust", "SQLite"],
        "series": "随手记", "series_order": 2, "related_projects": ["xiaohutao"]}
MESSAGE = {"nickname": "旅人", "content": "风轻轻的"}


def picture(fmt="PNG"):
    output = BytesIO()
    Image.new("RGB", (10, 10), (255, 190, 80)).save(output, fmt)
    return output.getvalue()


class API(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.settings = Settings(
            password=secrets.token_urlsafe(), secret=secrets.token_urlsafe(48),
            db=root / "test.db", uploads=root / "uploads",
        )
        self.client = self.enterContext(TestClient(create_app(self.settings)))
        self.admin = self.login()

    def login(self):
        response = self.client.post("/api/auth/login", json={"password": self.settings.password})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["token_type"], "bearer")
        return {"Authorization": "Bearer " + response.json()["access_token"]}

    def publish(self, **changes):
        response = self.client.post("/api/studio/posts", json={**POST, **changes}, headers=self.admin)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def test_schema_wal_health(self):
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0], "wal")
            self.assertEqual(db.execute("PRAGMA foreign_keys").fetchone()[0], 1)
            self.assertEqual({r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")},
                             {"posts", "notes", "guestbook", "post_comments", "media_assets",
                              "page_views", "site_settings"})
        response = self.client.get("/api/health")
        self.assertEqual(response.headers["cache-control"], "no-store")
        info = response.json()
        self.assertEqual((info["status"], info["postCount"], info["guestbookCount"]), ("ok", 0, 0))
        self.assertGreaterEqual(info["uptimeSeconds"], 0)
        if info["memoryMb"] is not None:
            self.assertGreater(info["memoryMb"], 0)

    def test_all_protected_routes(self):
        for method, path in [
            ("GET", "posts"), ("GET", "posts/a"), ("POST", "posts"), ("PUT", "posts/a"),
            ("DELETE", "posts/a"), ("POST", "notes"), ("DELETE", "notes/1"),
            ("DELETE", "guestbook/1"), ("PATCH", "guestbook/1/pin"), ("GET", "comments"),
            ("DELETE", "comments/1"), ("POST", "upload"), ("GET", "media"), ("DELETE", "media/1"),
            ("GET", "stats"), ("PUT", "site-now"), ("GET", "backup.zip"),
        ]:
            with self.subTest(path=path, method=method):
                result = self.client.request(method, "/api/studio/" + path)
                self.assertEqual(result.status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me").status_code, 401)
        self.assertEqual(self.client.get("/api/auth/me", headers=self.admin).json(), {"role": "admin"})
        yesterday = datetime.now(UTC) - timedelta(days=1)
        for claims in [
            {"iat": yesterday, "exp": yesterday, "sub": "admin"},
            {"iat": yesterday, "exp": yesterday + timedelta(days=2), "sub": "visitor"},
            {"iat": yesterday, "sub": "admin"},
        ]:
            bad = jwt.encode({**claims, "iss": "kumoma", "aud": "studio"}, self.settings.secret, algorithm="HS256")
            result = self.client.get("/api/auth/me", headers={"Authorization": "Bearer " + bad})
            self.assertEqual(result.status_code, 401)

    def test_bad_login_cooldown_and_secrets(self):
        url = "/api/auth/login"
        bad = self.client.post(url, json={"password": self.settings.password, "other": True})
        self.assertEqual(bad.status_code, 422)
        self.assertNotIn(self.settings.password, bad.text)
        for _ in range(5):
            self.assertEqual(self.client.post(url, json={"password": "wrong"}).status_code, 401)
        res = self.client.post(url, json={"password": self.settings.password})
        self.assertEqual(res.status_code, 429)
        self.assertIn("retry-after", res.headers)
        with patch.dict("os.environ", {"KUMOMA_ENV": "production", "KUMOMA_JWT_SECRET": ""}):
            with self.assertRaises(RuntimeError):
                Settings.load()

    def test_scrypt(self):
        stored = hash_password(self.settings.password)
        self.assertTrue(verify_password(self.settings.password, stored))
        self.assertFalse(verify_password("no", stored))

    def test_chinese_markdown_import(self):
        root = self.settings.db.parent / "源文件"
        root.mkdir()
        (root / "开发手记-01.md").write_text(
            "---\ntitle: 云隙\npubDate: 2026-12-01\nsummary: 茶\ntags: [随笔]\ncategory: 生活\n---\n正文。",
            encoding="utf8",
        )
        (root / "hidden.md").write_text("---\ndraft: true\n---\n不公开", encoding="utf8")
        settings = replace(self.settings, sources=root)
        with TestClient(create_app(settings)) as client:
            path = "/api/posts/开发手记-01"
            self.assertTrue(client.get(path).json()["is_static"])
            self.assertEqual(client.post(path + "/comments", json=MESSAGE).status_code, 201)
            self.assertEqual(import_posts(settings, root), (1, 0))
            self.assertEqual(client.get(path).json()["content_md"], "正文。")
            self.assertEqual(client.get("/api/posts/hidden").status_code, 404)
            self.assertEqual(len(client.get(path + "/comments").json()), 1)

    def test_real_article_library_in_isolation(self):
        source = Path(__file__).resolve().parents[2] / "src/content/blog"
        if not source.is_dir():
            self.skipTest("未随独立后端分发静态文库")
        settings = replace(self.settings, sources=source)
        added, skipped = import_posts(settings, source)
        self.assertEqual(skipped, 0)
        self.assertEqual(import_posts(settings, source), (0, added))
        self.assertEqual(len(self.client.get("/api/posts").json()), added)

    def test_production_policy_and_cors(self):
        settings = replace(self.settings, production=True, origins=("https://site.example",))
        with TestClient(create_app(settings)) as client:
            self.assertEqual(client.get("/api/docs").status_code, 404)
            for origin in ("https://site.example", "https://untrusted.example"):
                response = client.options("/api/guestbook", headers={
                    "Origin": origin, "Access-Control-Request-Method": "POST",
                })
                if origin in settings.origins:
                    self.assertEqual(response.headers["access-control-allow-origin"], origin)
                else:
                    self.assertNotIn("access-control-allow-origin", response.headers)
            response = client.post("/api/guestbook", content=b"x", headers={"content-length": str(11 * 1024**2)})
            self.assertEqual(response.status_code, 413)

    def test_cooldown_expiry_and_independent_visitors(self):
        self.publish()
        url = "/api/posts/cloud/like"
        with patch("app.security.monotonic", side_effect=[0, 1, 2, 61]):
            self.assertEqual(self.client.post(url).json()["likes"], 1)
            self.assertEqual(self.client.post(url).status_code, 429)
            with TestClient(self.client.app, client=("192.0.2.10", 50001)) as second:
                self.assertEqual(second.post(url).json()["likes"], 2)
            self.assertEqual(self.client.post(url).json()["likes"], 3)

    def test_drafts_and_presets(self):
        draft = self.publish(status="draft", content_md="")
        self.assertEqual(self.client.get("/api/posts").json(), [])
        self.assertEqual(self.client.get("/api/health").json()["postCount"], 0)
        url = "/api/posts/cloud"
        for tail in ["", "/comments"]:
            self.assertEqual(self.client.get(url + tail).status_code, 404)
        for tail in ["/like", "/comments"]:
            self.assertEqual(self.client.post(url + tail, json=MESSAGE).status_code, 404)
        self.assertEqual(self.client.get("/api/studio/posts", headers=self.admin).json()[0]["id"], draft["id"])
        admin_url = "/api/studio/posts/cloud"
        self.assertEqual(self.client.get(admin_url, headers=self.admin).json()["content_md"], "")
        for preset in ("night", "hud", "journal", "paper"):
            post = {**POST, "style_preset": preset}
            self.assertEqual(self.client.put(admin_url, headers=self.admin, json=post).status_code, 200)
            loaded = self.client.get(url).json()
            for key, value in post.items():
                self.assertEqual(loaded[key], value)
        self.assertEqual(self.client.post("/api/studio/posts", headers=self.admin, json=POST).status_code, 409)
        self.assertEqual(self.client.delete(admin_url, headers=self.admin).status_code, 204)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_conditional_post_update_monotonic_and_compatible(self):
        original = self.publish(status="draft")
        url = "/api/studio/posts/cloud"
        previous = original["updated_at"]
        with patch("app.routes.studio.timestamp", return_value=previous):
            for version in (True, True, None, False):
                data = {**POST, "title": "修改 " + previous}
                if version is not False:
                    data["expected_updated_at"] = previous if version else None
                result = self.client.put(url, json=data, headers=self.admin)
                self.assertEqual(result.status_code, 200, result.text)
                post = result.json()
                self.assertNotIn("expected_updated_at", post)
                self.assertEqual(datetime.fromisoformat(post["updated_at"]) - datetime.fromisoformat(previous),
                                 timedelta(milliseconds=1))
                previous = post["updated_at"]
        self.assertEqual(self.client.put(
            url, json={**POST, "expected_updated_at": "x" * 65}, headers=self.admin
        ).status_code, 422)
        self.assertEqual(self.client.post(
            "/api/studio/posts", json={**POST, "slug": "copy", "expected_updated_at": previous},
            headers=self.admin
        ).status_code, 422)

    def test_stale_update_returns_current_version_without_modification(self):
        original = self.publish()
        url = "/api/studio/posts/cloud"
        first = {**POST, "expected_updated_at": original["updated_at"], "summary": "新版本", "title": "已改"}
        server = self.client.put(url, json=first, headers=self.admin).json()
        for title in ["第二台设备", "核对时又有人修改"]:
            stale = {**first, "title": "本地编辑", "status": "draft", "slug": "renamed"}
            rejected = self.client.put(url, json=stale, headers=self.admin)
            self.assertEqual(rejected.status_code, 409)
            detail = rejected.json()["detail"]
            self.assertEqual(detail["code"], "VERSION_CONFLICT")
            self.assertIn("其他设备", detail["message"])
            self.assertEqual(detail["server_updated_at"], server["updated_at"])
            self.assertEqual(detail["server_post"], server)
            self.assertEqual(self.client.get(url, headers=self.admin).json(), server)
            first = {**POST, "expected_updated_at": server["updated_at"], "title": title}
            server = self.client.put(url, json=first, headers=self.admin).json()
        self.assertEqual(self.client.get("/api/posts/cloud").json()["title"], "核对时又有人修改")

    def test_two_conditional_writers_only_one_wins(self):
        version = self.publish()["updated_at"]

        def write(title):
            return self.client.put("/api/studio/posts/cloud", headers=self.admin,
                                   json={**POST, "title": title, "expected_updated_at": version})

        with ThreadPoolExecutor(max_workers=2) as pool:
            success, conflict = sorted(pool.map(write, ["甲", "乙"]), key=lambda r: r.status_code)
        self.assertEqual((success.status_code, conflict.status_code), (200, 409))
        self.assertEqual(conflict.json()["detail"]["server_post"], success.json())

    def test_search_filters_and_invalid_input(self):
        self.publish()
        self.publish(slug="test-2", category="游戏", title="星轨", tags=["C"], content_md="正文")
        for params in [{"q": "sqlite"}, {"q": "暖茶"}, {"tag": "Rust"}, {"category": "开发"}]:
            rows = self.client.get("/api/posts", params=params).json()
            self.assertEqual([p["slug"] for p in rows], ["cloud"])
            self.assertNotIn("content_md", rows[0])
        self.assertEqual(self.client.get("/api/posts?tag=Rust&category=游戏").json(), [])
        for params in [{"slug": "../escape"}, {"style_preset": "no"}, {"cover": "javascript:alert(1)"},
                       {"cover": "//bad.url"}, {"content_md": "  \n"}]:
            result = self.client.post("/api/studio/posts", headers=self.admin, json={**POST, **params})
            self.assertEqual(result.status_code, 422)

    def test_likes_comments_rename_and_moderation(self):
        self.publish()
        url = "/api/posts/cloud"
        self.assertEqual(self.client.post(url + "/like").json(), {"likes": 1})
        self.assertEqual(self.client.post(url + "/like").status_code, 429)
        comment = self.client.post(url + "/comments", json={**MESSAGE, "content": "<img> &"}).json()
        self.assertEqual(comment["content"], "&lt;img&gt; &amp;")
        self.assertNotIn("ip_hash", comment)
        edited = self.client.put("/api/studio/posts/cloud", headers=self.admin, json={**POST, "slug": "kumo"})
        self.assertEqual(edited.json()["likes"], 1)
        self.assertEqual(self.client.get(url).status_code, 404)
        url = "/api/posts/kumo/comments"
        self.assertEqual(self.client.get(url).json()[0]["post_slug"], "kumo")
        self.assertEqual(len(self.client.get("/api/studio/comments", headers=self.admin).json()), 1)
        self.assertEqual(self.client.delete("/api/studio/comments/1", headers=self.admin).status_code, 204)
        self.assertEqual(self.client.get(url).json(), [])
        for _ in range(4):
            self.assertEqual(self.client.post(url, json=MESSAGE).status_code, 201)
        self.assertEqual(self.client.post(url, json=MESSAGE).status_code, 429)
        self.client.delete("/api/studio/posts/kumo", headers=self.admin)
        self.assertEqual(self.client.get("/api/studio/comments", headers=self.admin).json(), [])

    def test_guestbook_plain_pinned_rate(self):
        url = "/api/guestbook"
        for bad in [{"nickname": "\u200b"}, {"content": "x" * 161}, {"paper_style": "other"}]:
            self.assertEqual(self.client.post(url, json={**MESSAGE, **bad}).status_code, 422)
        for i in range(5):
            msg = {"nickname": f"<i>{i}", "mood": "夏&晴", "paper_style": "sage", "content": "<script>hi"}
            data = self.client.post(url, json=msg).json()
            self.assertNotIn("ip_hash", data)
            self.assertEqual(data["nickname"], f"&lt;i&gt;{i}")
            self.assertEqual(data["mood"], "夏&amp;晴")
            self.assertEqual(data["content"], "&lt;script&gt;hi")
        with closing(connect(self.settings.db)) as db:
            self.assertRegex(db.execute("SELECT ip_hash FROM guestbook LIMIT 1").fetchone()[0], r"^[0-9a-f]{64}$")
        self.assertEqual(self.client.post(url, json=MESSAGE, headers={"X-Forwarded-For": "1.1.1.1"}).status_code, 429)
        admin_url = "/api/studio/guestbook/1"
        data = self.client.patch(admin_url + "/pin", headers=self.admin, json={"is_pinned": True}).json()
        self.assertTrue(data["is_pinned"])
        self.assertEqual(self.client.get(url).json()[0]["id"], 1)
        self.assertEqual(self.client.delete(admin_url, headers=self.admin).status_code, 204)
        self.assertEqual(self.client.get("/api/health").json()["guestbookCount"], 4)

    def test_notes(self):
        url = "/api/studio/notes"
        note = {"tag": "独立游戏", "content": "测试", "link": "/works/", "mood": "专注"}
        saved = self.client.post(url, headers=self.admin, json=note)
        self.assertEqual(saved.status_code, 201)
        self.assertEqual(self.client.get("/api/notes").json(), [saved.json()])
        self.assertEqual(self.client.delete(url + "/1", headers=self.admin).status_code, 204)
        self.assertEqual(self.client.get("/api/notes").json(), [])

    def test_upload_and_cleanup(self):
        self.assertTrue(features.check("webp"))
        for fmt, ext in [("PNG", "png"), ("GIF", "gif"), ("JPEG", "jpeg"), ("WEBP", "webp")]:
            data = picture(fmt)
            response = self.client.post("/api/studio/upload", headers=self.admin,
                                        files={"file": ("../demo." + ext, data, "image/" + ext)})
            self.assertEqual(response.status_code, 201, response.text)
            media = response.json()
            self.assertRegex(media["url"], r"^/uploads/\d{6}/[0-9a-f]{32}\.(png|gif|jpg|webp)$")
            stored = self.client.get(media["url"])
            self.assertEqual(stored.headers["content-type"], media["mime_type"])
            self.assertEqual(len(stored.content), media["size_bytes"])
            self.assertEqual(media.pop("original_size_bytes"), len(data))
            self.assertGreaterEqual(media.pop("saved_percent"), 0)
            with Image.open(BytesIO(stored.content)) as image:
                self.assertEqual(image.size, (10, 10))
                self.assertEqual(image.get_format_mimetype(), media["mime_type"])
            if fmt in ("GIF", "WEBP"):
                self.assertEqual(stored.content, data)
            self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [media])
            path = "/api/studio/media/" + str(media["id"])
            self.assertEqual(self.client.delete(path, headers=self.admin).status_code, 204)
            self.assertEqual(self.client.get(media["url"]).status_code, 404)

    def cos_settings(self):
        return replace(self.settings, media_storage="cos", cos_bucket="yun-picture-1234567890",
                       cos_region="ap-shanghai", cos_secret_id="mock-id", cos_secret_key="mock-key",
                       cos_cdn_base="https://img.kumoma.cn", cos_prefix="blog/images")

    def test_storage_settings_and_lazy_import(self):
        self.assertIsInstance(self.client.app.state.media_storage, LocalMediaStorage)
        settings = self.cos_settings()
        for field in ["cos_bucket", "cos_region", "cos_secret_id", "cos_secret_key", "cos_cdn_base"]:
            with self.assertRaises(ValueError):
                replace(settings, **{field: ""})
        for base in [
            "http://img.kumoma.cn", "https://img.kumoma.cn/", "https://", "https://id@img.kumoma.cn",
            "https://img.kumoma.cn:invalid", "https://img.kumoma.cn:70000", "https://img.kumoma.cn?x=1",
            "https://img.kumoma.cn/a/../b", "https://img.kumoma.cn%2fblog",
        ]:
            with self.assertRaises(ValueError):
                replace(settings, cos_cdn_base=base)
        for prefix in ["../posts", "a/../b", "/blog", "blog//post", "a%2Fb", "a\\b"]:
            with self.assertRaises(ValueError):
                replace(settings, cos_prefix=prefix)
        with self.assertRaises(ValueError):
            replace(settings, media_storage="other")
        with patch.dict("sys.modules", {"qcloud_cos": None}):
            app = create_app(settings)
            with self.assertRaises(HTTPException) as caught:
                _ = app.state.media_storage.client
            self.assertEqual(caught.exception.status_code, 503)
            self.assertIn("pip install cos-python-sdk-v5", caught.exception.detail)

    def test_private_cos_upload_optimized_and_delete_dispatch(self):
        def upload():
            data = BytesIO()
            Image.new("RGB", (2100, 800), "white").save(data, "JPEG", exif=Image.Exif().tobytes())
            result = self.client.post("/api/studio/upload", headers=self.admin,
                                      files={"file": ("x.jpg", data.getvalue(), "image/jpeg")})
            self.assertEqual(result.status_code, 201, result.text)
            return result.json()

        def delete(item):
            return self.client.delete("/api/studio/media/" + str(item["id"]), headers=self.admin)

        local = upload()
        settings, cos = self.cos_settings(), MagicMock()
        store = CosMediaStorage(settings, client=cos)
        self.client.app.state.media_storage = store
        saved = upload()
        args = cos.put_object.call_args.kwargs
        self.assertEqual(args["Bucket"], settings.cos_bucket)
        self.assertRegex(args["Key"], r"^blog/images/[0-9]{6}/[a-f0-9]{32}\.webp$")
        self.assertEqual(saved["url"], settings.cos_cdn_base + "/" + args["Key"])
        self.assertEqual(saved["filename"], args["Key"].split("/")[-1])
        self.assertNotIn("ACL", args)
        self.assertEqual(args["ContentType"], "image/webp")
        self.assertEqual(len(args["Body"]), saved["size_bytes"])
        with Image.open(BytesIO(args["Body"])) as image:
            self.assertEqual(image.width, 2048)
            self.assertFalse(image.getexif())
        for url in ["https://img.kumoma.cn.fake/" + args["Key"], store.base + "../evil.png",
                    "/uploads/../other.png", store.base + "%2Fbad.png", "other.png"]:
            with self.assertRaises(HTTPException) as caught:
                store.delete(url)
            self.assertEqual(caught.exception.status_code, 400)
        self.assertEqual(delete(local).status_code, 204)
        self.assertEqual(self.client.get(local["url"]).status_code, 404)
        cos.delete_object.assert_not_called()
        cos.delete_object.side_effect = RuntimeError("private")
        failure = delete(saved)
        self.assertEqual(failure.status_code, 502)
        self.assertNotIn("private", failure.text)
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json()[0]["id"], saved["id"])
        cos.delete_object.side_effect = None
        self.assertEqual(delete(saved).status_code, 204)
        cos.delete_object.assert_called_with(Bucket=settings.cos_bucket, Key=args["Key"])

    def test_media_insert_failure_removes_local_and_cos_objects(self):
        settings, cos = self.cos_settings(), MagicMock()
        with closing(connect(settings.db)) as db:
            db.execute("""CREATE TRIGGER reject_asset BEFORE INSERT ON media_assets
                          BEGIN SELECT RAISE(ABORT, 'forced failure'); END""")
        for storage in (LocalMediaStorage(settings.uploads), CosMediaStorage(settings, client=cos)):
            self.client.app.state.media_storage = storage
            with self.assertRaises(sqlite3.IntegrityError):
                self.client.post("/api/studio/upload", headers=self.admin,
                                 files={"file": ("one.png", picture(), "image/png")})
        self.assertFalse(any(p.is_file() for p in settings.uploads.rglob("*")))
        cos.delete_object.assert_called_once_with(Bucket=settings.cos_bucket, Key=cos.put_object.call_args.kwargs["Key"])
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [])

    def test_bad_media(self):
        png = picture()
        cases = [
            ("fake.png", b"<svg/>", "image/png", 415), ("fake.png", png[:10], "image/png", 415),
            ("fake.html", png, "image/png", 415), ("fake.png", png, "image/jpeg", 415),
            ("fake.webp", png, "image/webp", 415), ("big.png", png.ljust(MAX_SIZE + 1, b" "), "image/png", 413),
        ]
        for name, data, mime, status in cases:
            result = self.client.post("/api/studio/upload", files={"file": (name, data, mime)}, headers=self.admin)
            self.assertEqual(result.status_code, status, name)
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [])
        self.assertFalse(list(self.settings.uploads.rglob("*.*")))

    def test_static_registry_import_and_restore(self):
        root = self.settings.db.parent
        manifest = root / "static-posts.json"
        manifest.write_text(json.dumps([{"slug": "tea", "title": "暖茶", "date": "2026-12-11"}]), encoding="utf8")
        source = root / "articles"
        source.mkdir()
        (source / "tea.md").write_text(
            "---\ntitle: 暖茶\npubDate: 2026-12-11\ncategory: 随笔\ntags: [茶]\nsummary: 午后\n---\n茶\n",
            encoding="utf8",
        )
        settings = replace(self.settings, manifest=manifest)
        with TestClient(create_app(settings)) as client:
            self.assertEqual(client.get("/api/posts").json(), [])
            self.assertEqual(client.get("/api/health").json()["postCount"], 1)
            self.assertEqual(client.post("/api/posts/tea/like").json()["likes"], 1)
            self.assertEqual(client.post("/api/posts/tea/comments", json=MESSAGE).status_code, 201)
            self.assertEqual(client.delete("/api/studio/posts/tea", headers=self.admin).status_code, 404)
            self.assertEqual(import_posts(settings, source), (1, 0))
            self.assertEqual(import_posts(settings, source), (0, 1))
            self.assertEqual(client.get("/api/posts").json()[0]["slug"], "tea")
            self.assertEqual(client.get("/api/posts/tea").json()["likes"], 1)
            self.assertEqual(client.delete("/api/studio/posts/tea", headers=self.admin).status_code, 204)
            self.assertTrue(client.get("/api/posts/tea").json()["is_static"])
            self.assertEqual(len(client.get("/api/posts/tea/comments").json()), 1)

    def test_schema_upgrade_keeps_legacy_rows(self):
        self.publish()
        self.client.post("/api/guestbook", json=MESSAGE)
        with closing(connect(self.settings.db)) as db:
            db.executescript("DROP TABLE page_views; DROP TABLE site_settings;")
        with TestClient(create_app(self.settings)) as client:
            self.assertEqual(client.get("/api/posts/cloud").json()["content_md"], POST["content_md"])
            self.assertEqual(client.get("/api/guestbook").json()[0]["content"], MESSAGE["content"])
            self.assertEqual(client.get("/api/site-now").json(), {})
            self.assertEqual(client.get("/api/studio/stats", headers=self.admin).json()["total_views"], 0)

    def test_rss_merge_order_escape_and_visibility(self):
        manifest = self.settings.db.with_name("static-posts.json")
        manifest.write_text(json.dumps([
            {"slug": "茶", "title": "手记 & <风>", "date": "2002-01-01", "summary": "抹茶 & 米纸"},
            {"slug": "cloud", "title": "静态旧版", "date": "2001-01-01"},
            {"slug": "later", "title": "星轨", "date": "2100-01-01T00:00:00+08:00"},
        ]), encoding="utf8")
        self.publish(slug="草稿", title="尚未公开", status="draft")
        self.publish(title="云 & 风 <1>", summary="正文\x01 & <茶>")
        self.publish(slug="随笔", title="小窗")
        settings = replace(self.settings, manifest=manifest, site_url="https://kumoma.test/")
        with TestClient(create_app(settings)) as client:
            response = client.get("/api/rss.xml")
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.headers["content-type"].startswith("application/rss+xml"))
            for hidden in ["xml-stylesheet", "尚未公开", "静态旧版", "fn main"]:
                self.assertNotIn(hidden, response.text)
            root = ET.fromstring(response.content)
            self.assertEqual((root.tag, root.get("version")), ("rss", "2.0"))
            self.assertEqual(root.findtext("channel/language"), "zh-CN")
            description = root.findtext("channel/description")
            for topic in ("Python", "Java", "C++", "独立游戏"):
                self.assertIn(topic, description)
            self.assertNotIn("Rust", description)
            items = root.findall("channel/item")
            self.assertEqual(len(items), 4)
            dates = [parsedate_to_datetime(item.findtext("pubDate")) for item in items]
            self.assertEqual(dates, sorted(dates, reverse=True))
            self.assertEqual(items[-1].findtext("title"), "手记 & <风>")
            self.assertEqual(items[-1].findtext("description"), "抹茶 & 米纸")
            self.assertEqual(items[-1].findtext("link"), "https://kumoma.test/blog/%E8%8C%B6/")
            links = {item.findtext("title"): item.findtext("link") for item in items}
            self.assertTrue(links["小窗"].endswith("slug=%E9%9A%8F%E7%AC%94"))
            self.assertEqual(links["云 & 风 <1>"], "https://kumoma.test/blog/read/?slug=cloud")
            online = next(item for item in items if item.findtext("title") == "云 & 风 <1>")
            self.assertEqual(online.findtext("description"), "正文 & <茶>")
            self.assertEqual([e.text for e in online.findall("category")], ["开发", "Rust", "SQLite"])
            for item in items:
                self.assertEqual(item.findtext("guid"), item.findtext("link"))

    def test_rss_origin_from_request(self):
        response = self.client.get("/api/rss.xml", headers={
            "host": "localhost:4321", "x-forwarded-host": "wrong.test", "x-forwarded-proto": "https",
        })
        self.assertEqual(ET.fromstring(response.content).findtext("channel/link"), "http://localhost:4321/")
        for invalid in ("abc@host", "dummy.test:99999", "site.test/path", "x.bad?origin"):
            self.assertEqual(self.client.get("/api/rss.xml", headers={"host": invalid}).status_code, 400)
        with patch.dict("os.environ", {"KUMOMA_SITE_URL": "https://cloud.test", "KUMOMA_WEBHOOK_URL": ""}):
            settings = Settings.load()
            self.assertEqual((settings.site_url, settings.webhook_url), ("https://cloud.test", ""))

    def upload_file(self, data: bytes, ext: str):
        response = self.client.post("/api/studio/upload", headers=self.admin,
                                    files={"file": ("photo." + ext, data, "image/" + ext)})
        self.assertEqual(response.status_code, 201, response.text)
        result = response.json()
        stored = self.client.get(result["url"])
        self.assertEqual(stored.status_code, 200)
        self.assertEqual(result["original_size_bytes"], len(data))
        self.assertEqual(result["size_bytes"], len(stored.content))
        expected = max(0, round(100 * (len(data) - len(stored.content)) / len(data), 1))
        self.assertEqual(result["saved_percent"], expected)
        self.assertEqual(stored.headers["content-type"], result["mime_type"])
        return result, stored.content

    def test_optimized_webp_orientation_exif_size_and_alpha(self):
        for fmt in ("jpeg", "png"):
            with self.subTest(fmt=fmt):
                mode = "RGBA" if fmt == "png" else "RGB"
                image = Image.new(mode, (3072, 1536), (197, 141, 52))
                image.paste((51, 33, 11), (0, 0, 1536, 1536))
                if fmt == "png":
                    image.putalpha(127)
                exif = Image.Exif()
                exif[274] = 6
                exif[272] = "Private camera"
                exif[34853] = {1: "N", 2: (32, 10, 0)}
                data = BytesIO()
                image.save(data, fmt, exif=exif)
                result, stored = self.upload_file(data.getvalue(), fmt)
                self.assertNotIn(b"Private camera", stored)
                self.assertGreater(result["saved_percent"], 0)
                self.assertEqual(result["mime_type"], "image/webp")
                self.assertTrue(result["url"].endswith(".webp"))
                with Image.open(BytesIO(stored)) as saved:
                    self.assertEqual(saved.size, (1024, 2048))
                    self.assertFalse(saved.getexif())
                    self.assertLess(saved.getpixel((5, 5))[0], saved.getpixel((5, 2000))[0])
                    if fmt == "png":
                        self.assertEqual(saved.getpixel((10, 10))[3], 127)

    def test_small_png_fallback_also_strips_metadata(self):
        source = Image.frombytes("1", (128, 128), bytes((i * 19) % 251 for i in range(2048)))
        data = BytesIO()
        exif = Image.Exif()
        exif[272] = "camera"
        source.save(data, "PNG", exif=exif)
        result, stored = self.upload_file(data.getvalue(), "png")
        self.assertEqual(result["mime_type"], "image/png")
        self.assertLess(len(stored), len(data.getvalue()))
        with Image.open(BytesIO(stored)) as saved:
            self.assertEqual(saved.mode, source.mode)
            self.assertFalse(saved.getexif())
            self.assertEqual(saved.convert("1").tobytes(), source.tobytes())

    def test_animated_gif_preserves_frames(self):
        frames = [Image.new("RGB", (12, 9), color) for color in ("#543821", "#d09445")]
        data = BytesIO()
        frames[0].save(data, "GIF", save_all=True, append_images=frames[1:], duration=[80, 120], loop=0)
        media, stored = self.upload_file(data.getvalue(), "gif")
        self.assertEqual(stored, data.getvalue())
        self.assertEqual(media["saved_percent"], 0)
        with Image.open(BytesIO(stored)) as animation:
            self.assertEqual(animation.n_frames, 2)
            animation.seek(1)
            self.assertEqual(animation.info["duration"], 120)

    def test_upload_pxl_limit(self):
        data = BytesIO()
        Image.new("1", (8001, 4000)).save(data, "PNG")
        response = self.client.post("/api/studio/upload", headers=self.admin,
                                    files={"file": ("big.png", data.getvalue(), "image/png")})
        self.assertEqual(response.status_code, 413)
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [])

    def test_view_dedup_expiry_and_anonymity(self):
        view = {"path": "/blog/read/?slug=茶", "title": "焙茶", "kind": "blog"}
        url = "/api/metrics/view"
        with patch("app.security.monotonic", return_value=0) as clock:
            first = self.client.post(url, json=view)
            self.assertTrue(first.json()["counted"])
            self.assertNotIn("set-cookie", first.headers)
            clock.return_value = 599.999
            same = self.client.post(url, json={**view, "path": "/blog/read/?slug=%e8%8c%b6"})
            self.assertFalse(same.json()["counted"])
            self.assertTrue(self.client.post(url, json={**view, "path": "/blog/cloud/"}).json()["counted"])
            clock.return_value = 600
            self.assertTrue(self.client.post(url, json=view).json()["counted"])
            with TestClient(self.client.app, client=("192.0.2.10", 50123)) as second:
                self.assertTrue(second.post(url, json=view).json()["counted"])
        stats = self.client.get("/api/studio/stats", headers=self.admin).json()
        self.assertEqual(stats["total_views"], 4)
        self.assertEqual(stats["top_posts"][0],
                         {"path": "/blog/read/?slug=%E8%8C%B6", "views": 3, "title": "焙茶"})
        with closing(connect(self.settings.db)) as conn:
            columns = [row["name"] for row in conn.execute("PRAGMA table_info(page_views)")]
            self.assertEqual(columns, ["path", "day", "kind", "title", "views"])

    def test_view_concurrency_and_path_restrictions(self):
        url = "/api/metrics/view"
        body = {"path": "/", "title": "云隙", "kind": "page"}
        with ThreadPoolExecutor(max_workers=8) as pool:
            calls = list(pool.map(lambda _: self.client.post(url, json=body).json()["counted"], range(12)))
        self.assertEqual(sum(calls), 1)
        for kind, path in [
            ("page", "/studio/"), ("page", "/?email=private"), ("work", "/blog/cloud/"),
            ("blog", "/blog/read/?slug=cloud&other=x"), ("blog", "/blog/%2e%2e/"),
            ("blog", "/blog/read/"), ("blog", "/blog/cloud/?referrer=x"),
            ("work", "https://wrong.test/"), ("page", "//site.test/"), ("other", "/"),
        ]:
            response = self.client.post(url, json={**body, "kind": kind, "path": path})
            self.assertEqual(response.status_code, 422, path)
        self.assertEqual(self.client.get("/api/studio/stats", headers=self.admin).json()["total_views"], 1)

    @patch("app.metrics.today", return_value=date(2026, 1, 3))
    def test_seven_day_chart_and_top_five(self, _today):
        url = "/api/studio/stats"
        initial = self.client.get(url, headers=self.admin).json()
        self.assertEqual(initial["top_posts"], [])
        self.assertEqual(initial["daily"][0], {"day": "2025-12-28", "views": 0})
        self.assertEqual(initial["daily"][-1], {"day": "2026-01-03", "views": 0})
        with closing(connect(self.settings.db)) as conn, conn:
            for kind, prefix in (("blog", "blog"), ("work", "works")):
                for i in range(1, 7):
                    conn.execute("INSERT INTO page_views VALUES(?,?,?,?,?)",
                                 (f"/{prefix}/{i}/", "2026-01-01", kind, f"文章{i}", i))
            conn.execute("INSERT INTO page_views VALUES('/blog/1/', '2025-12-27','blog','旧标题',9)")
        view = {"path": "/works/1/", "title": "作品一", "kind": "work"}
        self.client.post("/api/metrics/view", json=view)
        stats = self.client.get(url, headers=self.admin).json()
        self.assertEqual(stats["total_views"], 52)
        self.assertEqual([v["views"] for v in stats["daily"]], [0, 0, 0, 0, 42, 0, 1])
        self.assertEqual([v["views"] for v in stats["top_posts"]], [10, 6, 5, 4, 3])
        self.assertEqual(stats["top_posts"][0]["title"], "文章1")
        self.assertEqual([v["views"] for v in stats["top_works"]], [6, 5, 4, 3, 2])

    def test_site_now_defaults_validation_and_restart(self):
        url = "/api/studio/site-now"
        now = {"focus": "开发新关卡", "progress": 0, "game": "旅程", "gameProgress": 100,
               "anime": "云上", "stars": 5}
        self.assertEqual(self.client.get("/api/site-now").json(), {})
        self.assertEqual(self.client.put(url, headers=self.admin, json=now).json(), now)
        for change in [{"progress": -1}, {"stars": 0}, {"stars": 6}, {"gameProgress": 101},
                       {"anime": " "}, {"game": "茶" * 65}, {"invalid": True}, {"progress": True}]:
            bad = self.client.put(url, headers=self.admin, json={**now, **change})
            self.assertEqual(bad.status_code, 422)
        self.assertEqual(self.client.get("/api/site-now").json(), now)
        now.update(progress=33)
        self.assertEqual(self.client.put(url, headers=self.admin, json=now).json(), now)
        with TestClient(create_app(self.settings)) as client:
            self.assertEqual(client.get("/api/site-now").json(), now)
        with closing(connect(self.settings.db)) as conn:
            self.assertEqual(conn.execute("SELECT count(*) FROM site_settings").fetchone()[0], 1)

    def test_backup_zip_consistent_snapshot_and_markdown(self):
        public = self.publish(cover="/uploads/test.webp", migrated_from="CSDN",
                              original_url="https://blog.csdn.net/article", style_preset="journal",
                              summary="正文含有换行\n以及特殊符号:\n---")
        draft = self.publish(slug="待写", title="未公开", status="draft", content_md="")
        self.client.post("/api/posts/cloud/comments", json=MESSAGE)
        self.client.post("/api/posts/cloud/like")
        source = self.settings.db.parent
        (source / ".env").write_text("never-export-this", encoding="utf8")
        with closing(connect(self.settings.db)) as db:
            db.execute("INSERT INTO page_views VALUES('/','2026-01-01','page','云隙',42)")
            db.commit()
            response = self.client.get("/api/studio/backup.zip", headers=self.admin)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "application/zip")
        self.assertRegex(response.headers["content-disposition"], r'attachment; filename="kumoma-backup-\d{8}.zip"')
        self.assertEqual(response.headers["cache-control"], "no-store")
        with ZipFile(BytesIO(response.content)) as archive:
            self.assertIsNone(archive.testzip())
            self.assertEqual(set(archive.namelist()), {"kumoma.db", "posts/cloud.md", "posts/待写.md"})
            for name in archive.namelist():
                for secret in (self.settings.secret, self.settings.password, "never-export-this"):
                    self.assertNotIn(secret.encode(), archive.read(name))
            snapshot = source / "restore.db"
            snapshot.write_bytes(archive.read("kumoma.db"))
            with closing(sqlite3.connect(snapshot)) as db:
                self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
                self.assertEqual(db.execute("SELECT count(*) FROM posts").fetchone()[0], 2)
                self.assertEqual(db.execute("SELECT count(*) FROM post_comments").fetchone()[0], 1)
                self.assertEqual(db.execute("SELECT views FROM page_views").fetchone()[0], 42)
            for post in (public, draft):
                raw = archive.read("posts/" + post["slug"] + ".md").decode()
                self.assertTrue(raw.startswith("---\n"))
                front, body = raw[4:].split("\n---\n", 1)
                meta = yaml.safe_load(front)
                self.assertEqual(body, post["content_md"])
                self.assertEqual(meta["draft"], post["status"] == "draft")
                for key in ("title", "slug", "category", "tags", "series", "summary", "status"):
                    self.assertEqual(meta[key], post[key])
                for key, field in (("seriesOrder", "series_order"), ("stylePreset", "style_preset"),
                                   ("relatedProjects", "related_projects"), ("pubDate", "created_at"),
                                   ("updatedDate", "updated_at"), ("cover", "cover"),
                                   ("originalUrl", "original_url"), ("migratedFrom", "migrated_from")):
                    self.assertEqual(meta.get(key), post[field])
                self.assertEqual(meta["likes"], int(post["slug"] == "cloud"))

    def test_honeypot_and_disabled_webhook(self):
        self.publish()
        with patch("app.webhook.send") as send:
            for url in ("/api/guestbook", "/api/posts/cloud/comments"):
                trap = {**MESSAGE, "website": "https://unwanted.test"}
                self.assertEqual(self.client.post(url, json=trap).status_code, 400)
                self.assertEqual(self.client.post(url, json={**MESSAGE, "website": " "}).status_code, 400)
                self.assertEqual(self.client.get(url).json(), [])
                self.assertEqual(self.client.post(url, json={**MESSAGE, "website": ""}).status_code, 201)
                self.assertNotIn("website", self.client.get(url).json()[0])
            send.assert_not_called()

    def test_webhook_sent_after_commit_and_failure_isolated(self):
        self.publish()
        settings = replace(self.settings, webhook_url="https://hooks.test/private-key")
        with TestClient(create_app(settings)) as client, patch("app.webhook.send") as send:
            for url in ("/api/guestbook", "/api/posts/cloud/comments"):
                self.assertEqual(client.post(url, json={**MESSAGE, "website": "spam"}).status_code, 400)
                self.assertEqual(client.post(url, json=MESSAGE).status_code, 201)
                dest, payload = send.await_args.args
                self.assertEqual(dest, settings.webhook_url)
                self.assertEqual(set(payload), {"title", "nickname", "summary", "time"})
                self.assertEqual(payload["summary"], MESSAGE["content"])
                self.assertEqual(payload["nickname"], MESSAGE["nickname"])
            self.assertEqual(client.post("/api/posts/absent/comments", json=MESSAGE).status_code, 404)
            self.assertEqual(send.await_count, 2)
            send.side_effect = OSError("private-key")
            with self.assertLogs("app.webhook", "WARNING") as logs:
                self.assertEqual(client.post("/api/guestbook", json=MESSAGE).status_code, 201)
            self.assertNotIn("private-key", str(logs.output))
            self.assertEqual(len(client.get("/api/guestbook").json()), 2)


class Notifications(unittest.IsolatedAsyncioTestCase):

    async def test_response_arrives_while_webhook_is_waiting(self):
        # TestClient 会等待全部后台任务，因此在 ASGI 的发送端直接检查响应时序。
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            app = create_app(Settings(
                password="test", secret=secrets.token_urlsafe(48),
                db=root / "temporary.db", uploads=root / "uploads",
                webhook_url="https://hooks.test",
            ))
            payload = json.dumps(MESSAGE).encode()
            scope = {
                "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
                "http_version": "1.1", "method": "POST", "scheme": "https",
                "path": "/api/guestbook", "query_string": b"",
                "server": ("kumoma.test", 443), "client": ("192.0.2.11", 1234),
                "headers": [(b"host", b"kumoma.test"), (b"content-type", b"application/json")],
            }
            started, complete, release = asyncio.Event(), asyncio.Event(), asyncio.Event()
            incoming = asyncio.Queue()
            incoming.put_nowait({"type": "http.request", "body": payload})
            messages = []

            async def send(message):
                messages.append(message)
                if message["type"] == "http.response.body" and not message.get("more_body"):
                    complete.set()

            async def slow_endpoint(*_):
                started.set()
                await release.wait()

            async with app.router.lifespan_context(app):
                with patch("app.webhook.send", side_effect=slow_endpoint):
                    task = asyncio.create_task(app(scope, incoming.get, send))
                    try:
                        async with asyncio.timeout(2):
                            await started.wait()
                            await complete.wait()
                        self.assertFalse(task.done())
                        self.assertEqual(messages[0]["status"], 201)
                        with closing(connect(app.state.settings.db)) as conn:
                            self.assertEqual(conn.execute("SELECT count(*) FROM guestbook").fetchone()[0], 1)
                    finally:
                        release.set()
                        await task

    async def test_webhook_rejects_private_and_mixed_dns(self):
        loop = asyncio.get_running_loop()
        with patch("asyncio.open_connection") as connect_mock, patch.object(loop, "getaddrinfo") as dns:
            for bad in ("ftp://host/path", "http://name:secret@host", "https://host/line\nbreak", "file:///x"):
                with self.assertRaises(ValueError):
                    await webhook.send(bad, {})
            dns.assert_not_called()
            for blocked in ("::1", "127.0.0.1", "10.0.0.1", "192.168.1.10", "169.254.1.2", "172.16.0.1",
                            "fe80::1", "fd00::12", "::ffff:127.0.0.1", "224.0.0.2", "0.0.0.0", "100.64.0.1"):
                dns.return_value = [(0, 0, 0, "", (ip, 443)) for ip in ("1.1.1.1", blocked)]
                with self.assertRaises(ValueError):
                    await webhook.send("https://hooks.test", {})
            connect_mock.assert_not_called()

    async def test_pinned_https_host_no_redirects_and_timeout(self):
        loop = asyncio.get_running_loop()
        writer, reader = MagicMock(), AsyncMock()
        writer.drain = AsyncMock()
        response = (reader, writer)
        resolved = [(0, 0, 0, "", ("1.1.1.1", 443))]
        with (patch.object(loop, "getaddrinfo", return_value=resolved) as dns,
              patch("asyncio.open_connection", return_value=response) as connection,
              patch("ssl.create_default_context")):
            reader.readline.return_value = b"HTTP/1.1 200 OK\r\n"
            await webhook.send("https://hooks.test/notify?key=data", {"title": "茶"})
            self.assertEqual(dns.await_count, 1)
            self.assertEqual(connection.await_args.args, ("1.1.1.1", 443))
            self.assertEqual(connection.await_args.kwargs["server_hostname"], "hooks.test")
            request = writer.write.call_args.args[0]
            self.assertIn(b"POST /notify?key=data HTTP/1.1\r\nHost: hooks.test", request)
            self.assertEqual(json.loads(request.split(b"\r\n\r\n")[1]), {"title": "茶"})
            writer.close.assert_called_once()
            reader.readline.return_value = b"HTTP/1.1 302 Found\r\n"
            with self.assertRaises(OSError):
                await webhook.send("https://hooks.test", {})
            self.assertEqual(connection.await_count, 2)
        self.assertEqual(webhook.TIMEOUT, 3)

        async def stall(*_):
            await asyncio.sleep(30)

        with (patch.object(webhook, "TIMEOUT", 0.01), patch("app.webhook.send", side_effect=stall),
              self.assertLogs("app.webhook", "WARNING") as logs):
            await asyncio.wait_for(webhook.deliver("https://hooks.test", {}), 1)
        self.assertIn("TimeoutError", str(logs.output))


if __name__ == "__main__":
    unittest.main()
