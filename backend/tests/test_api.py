from contextlib import closing
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from io import BytesIO
import json
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
import jwt
from PIL import Image, features

from app.auth import hash_password, verify_password
from app.config import Settings
from app.db import connect
from app.main import create_app
from app.media import MAX_SIZE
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
                             {"posts", "notes", "guestbook", "post_comments", "media_assets"})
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
            self.assertEqual(self.client.get(media["url"]).content, data)
            self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [media])
            path = "/api/studio/media/" + str(media["id"])
            self.assertEqual(self.client.delete(path, headers=self.admin).status_code, 204)
            self.assertEqual(self.client.get(media["url"]).status_code, 404)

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


if __name__ == "__main__":
    unittest.main()
