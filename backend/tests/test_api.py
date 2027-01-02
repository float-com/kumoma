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
import ssl
import tempfile
from threading import Barrier, Event
import unittest
from unittest.mock import AsyncMock, MagicMock, patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from fastapi import HTTPException
from fastapi.testclient import TestClient
import jwt
import yaml
from PIL import Image, features

from app.auth import ScryptBusy, hash_password, verify_password
from app.config import Settings
from app.db import SCHEMA, connect, initialize
from app.static_posts import registry
from app.main import create_app
from app.models import safe_url
from app.security import RateLimiter
from app.media import MAX_SIZE, CosMediaStorage, LocalMediaStorage
from app import metrics, webhook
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

    def test_adjacent_logins_have_distinct_tokens_even_in_the_same_second(self):
        with patch("app.auth.datetime") as clock:
            clock.now.return_value = datetime.now(UTC)
            first, second = self.login(), self.login()
        self.assertNotEqual(first, second)
        for auth in (first, second):
            self.assertEqual(self.client.get("/api/studio/posts", headers=auth).status_code, 200)

    def test_post_reading_units_match_reader(self):
        from app.db import reading_words

        cases = json.loads((Path(__file__).with_name("reading.json")).read_text(encoding="utf-8"))
        for i, (source, repeat, count) in enumerate(cases):
            markdown = source * repeat
            self.assertEqual(reading_words(markdown), count)
            if markdown:
                self.publish(slug=f"words-{i}", content_md=markdown)
        rows = self.client.get("/api/posts").json()
        self.assertEqual({p["slug"]: p["word_count"] for p in rows},
                         {f"words-{i}": n for i, (s, _, n) in enumerate(cases) if s})
        self.assertTrue(all("content_md" not in p for p in rows))

    def test_word_count_migrates_once_preserving_versions_and_replies(self):
        saved = self.publish(content_md="茶🍂 A_1 B23 云")
        self.publish(slug="hidden", status="draft", content_md="草稿 123")
        self.client.post("/api/posts/cloud/like")
        self.client.post("/api/posts/cloud/comments", json=MESSAGE)
        with closing(connect(self.settings.db)) as db, db:
            if "word_count" in {col["name"] for col in db.execute("PRAGMA table_info(posts)")}:
                db.execute("ALTER TABLE posts DROP COLUMN word_count")
            db.execute("INSERT INTO posts(slug,title,summary,category,tags_json,style_preset,"
                       "related_projects_json,status,created_at,updated_at) "
                       "VALUES('legacy','旧文','','','[]','paper','[]','published','old','old')")
        initialize(self.settings)
        with closing(connect(self.settings.db)) as db, db:
            cols = {c["name"]: c for c in db.execute("PRAGMA table_info(posts)")}
            self.assertIn("word_count", cols)
            self.assertEqual((cols["word_count"]["notnull"], cols["word_count"]["dflt_value"]), (1, "0"))
            self.assertEqual(dict(db.execute("SELECT slug,word_count FROM posts")),
                             {"cloud": 4, "hidden": 3, "legacy": 0})
            db.execute("CREATE TRIGGER once_only BEFORE UPDATE OF word_count ON posts "
                       "BEGIN SELECT RAISE(ABORT, 'repeated migration'); END")
        initialize(self.settings)
        current = self.client.get("/api/posts/cloud").json()
        self.assertEqual(current["updated_at"], saved["updated_at"])
        self.assertEqual(current["likes"], 1)
        self.assertEqual(len(self.client.get("/api/posts/cloud/comments").json()), 1)
        self.assertEqual(self.client.get("/api/posts").json()[0]["word_count"], 4)

    def test_word_count_written_on_edit_and_list_does_not_invoke_python_udf(self):
        from app.routes.public import posts

        self.publish(content_md="风吹过 test_02")
        self.publish(slug="minimal", content_md="🍃")
        data = self.client.put("/api/studio/posts/cloud", headers=self.admin,
                               json={**POST, "content_md": "山 cloud_12"}).json()
        self.assertEqual(data["content_md"], "山 cloud_12")
        with closing(connect(self.settings.db)) as db:
            self.assertIn("word_count", [row["name"] for row in db.execute("PRAGMA table_info(posts)")])
            self.assertEqual(dict(db.execute("SELECT slug,word_count FROM posts")), {"cloud": 2, "minimal": 0})
            db.set_authorizer(lambda action, name, func, *_: sqlite3.SQLITE_DENY
                              if action == sqlite3.SQLITE_FUNCTION and func == "reading_words" else sqlite3.SQLITE_OK)
            self.assertEqual({p["slug"]: p["word_count"] for p in posts(db, "", "", "")},
                             {"cloud": 2, "minimal": 0})
        self.assertEqual(self.client.get("/api/posts", params={"q": "cloud_12"}).json()[0]["word_count"], 2)

    def test_slug_han_matches_reader_for_extended_characters(self):
        # Node 24 的 Unicode 17 Han 比旧版 Pydantic 正则多 4321 个字。含扩展 J 首尾及保留区边界。
        slug = "\U000323b0\U00033479-abc"
        self.publish(slug=slug, content_md=slug)
        self.assertEqual(self.client.get("/api/posts/" + slug).status_code, 200)
        self.assertEqual(self.client.get("/api/posts").json()[0]["word_count"], 3)
        for invalid in ["\U0003347a", "-云", "a/茶", "💬", "a" * 97]:
            result = self.client.post("/api/studio/posts", json={**POST, "slug": invalid}, headers=self.admin)
            self.assertEqual(result.status_code, 422)

    def test_paper_comment_preserve_newlines_and_unicode_limits(self):
        self.publish()
        for url, limit in [("/api/guestbook", 160), ("/api/posts/cloud/comments", 600)]:
            for line_break in ["\n", "\r\n"]:
                text = "云" * (limit - len(line_break) - 1) + line_break + "🍁"
                response = self.client.post(url, json={**MESSAGE, "content": text})
                self.assertEqual(response.status_code, 201, response.text)
                self.assertEqual(response.json()["content"], text.replace("\r\n", "\n"))
            too_long = self.client.post(url, json={**MESSAGE, "content": "🍂" * (limit + 1)})
            self.assertEqual(too_long.status_code, 422)

    def test_schema_wal_health(self):
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0], "wal")
            self.assertEqual(db.execute("PRAGMA foreign_keys").fetchone()[0], 1)
            self.assertEqual({r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")},
                             {"posts", "notes", "guestbook", "post_comments", "post_likes", "media_assets",
                              "page_views", "site_settings", "sqlite_sequence"})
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

    def test_studio_auth_rejects_before_asgi_receive_or_spooling(self):
        origin = "https://app.test"
        app = create_app(replace(self.settings, origins=(origin,)))
        payload = b" " * (5 * 1024**2)
        form = (b'--bound\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n'
                b'Content-Type: image/png\r\n\r\n' + payload + b"\r\n--bound--\r\n")

        async def check(path, media, body, token):
            headers = [(b"origin", origin.encode()), (b"content-type", media),
                       (b"content-length", str(len(body)).encode())]
            if token:
                headers.append((b"authorization", token))
            scope = {"type": "http", "method": "POST", "path": "/api/studio/" + path,
                     "scheme": "https", "http_version": "1.1", "query_string": b"", "headers": headers}
            receive = AsyncMock(return_value={"type": "http.request", "body": body, "more_body": False})
            sent = []

            async def send(message):
                sent.append(message)

            with patch("starlette.formparsers.SpooledTemporaryFile", wraps=tempfile.SpooledTemporaryFile) as spool, \
                    patch("json.loads", wraps=json.loads) as loads:
                await app(scope, receive, send)
            self.assertEqual(sent[0]["status"], 401)
            self.assertEqual((receive.await_count, spool.call_count, loads.call_count), (0, 0, 0))
            result = dict(sent[0]["headers"])
            self.assertEqual(result[b"www-authenticate"], b"Bearer")
            self.assertEqual(result[b"cache-control"], b"no-store")
            self.assertEqual(result[b"x-content-type-options"], b"nosniff")
            self.assertEqual(result[b"access-control-allow-origin"], origin.encode())

        for token in (None, b"Bearer invalid"):
            for args in (("upload", b"multipart/form-data; boundary=bound", form),
                         ("posts", b"application/json", b"{}" + payload)):
                with self.subTest(path=args[0], token=token):
                    asyncio.run(check(*args, token))
        with TestClient(app) as client:
            preflight = client.options("/api/studio/upload", headers={
                "Origin": origin, "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            })
            self.assertEqual(preflight.status_code, 200)
            self.assertEqual(preflight.headers["access-control-allow-origin"], origin)
            result = client.post("/api/studio/upload", headers=self.admin,
                                 files={"file": ("ok.png", picture(), "image/png")})
            self.assertEqual(result.status_code, 201, result.text)

    def test_login_busy_refunds_only_its_own_attempt(self):
        login = "/api/auth/login"
        def attempt():
            return self.client.post(login, json={"password": self.settings.password}).status_code

        with patch("app.routes.auth.verify_password", side_effect=ScryptBusy):
            with ThreadPoolExecutor(max_workers=5) as workers:
                self.assertEqual(list(workers.map(lambda _: attempt(), range(5))), [503] * 5)
        self.assertEqual(attempt(), 200)
        for _ in range(4):
            self.assertEqual(self.client.post(login, json={"password": "wrong"}).status_code, 401)
        with patch("app.routes.auth.verify_password", side_effect=ScryptBusy):
            self.assertEqual(attempt(), 503)
        self.assertEqual(self.client.post(login, json={"password": "wrong"}).status_code, 401)
        self.assertEqual(attempt(), 429)

    def test_unconfigured_login_does_not_charge_failure_quota(self):
        with TestClient(create_app(replace(self.settings, password=""))) as client:
            for _ in range(6):
                self.assertEqual(client.post("/api/auth/login", json={"password": "fixture"}).status_code, 503)
            self.assertFalse(client.app.state.login_limiter.events)

    def test_busy_login_slots_do_not_queue_extra_password_work(self):
        barrier = Barrier(3, timeout=5)
        release = Event()
        def verify(*args):
            barrier.wait()
            release.wait(timeout=5)
            return True

        def login():
            return self.client.post("/api/auth/login", json={"password": "fixture"})

        with patch("app.routes.auth.verify_password", side_effect=verify) as check, \
                ThreadPoolExecutor(max_workers=2) as workers:
            active = [workers.submit(login) for _ in range(2)]
            try:
                barrier.wait()
                check.side_effect = lambda *_: False
                self.assertEqual(login().status_code, 503)
                self.assertEqual(check.call_count, 2)
                self.assertEqual(self.client.get("/api/health").status_code, 200)
            finally:
                release.set()
            self.assertEqual([response.result().status_code for response in active], [200, 200])

    def test_limiter_refund_same_time_uses_exact_reservation_and_throttles_full_sweeps(self):
        limiter = RateLimiter(capacity=4)
        key = ("login",)
        with patch("app.security.monotonic", return_value=100):
            limiter.take(key, 2)
            busy = limiter.take(key, 2)
            limiter.refund(key, busy)
            limiter.refund(key, busy)
            self.assertEqual(limiter.try_take(key, 2, 60), 0)
            self.assertEqual(limiter.try_take(key, 2, 60), 60)
            with patch.object(limiter.events, "items", wraps=limiter.events.items) as scans:
                for i in range(30):
                    limiter.take(("view", i), 1)
                self.assertLessEqual(scans.call_count, 1)
                self.assertEqual(len(limiter.events), 4)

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

    def test_yaml_optional_fields_and_frontmatter_at_eof(self):
        directory = self.settings.db.parent / "sources"
        directory.mkdir()
        (directory / "note.md").write_text(
            "---   \ntitle: 茶\npubDate: 2026-12-01\nupdatedDate:\nrelatedProjects:\nstylePreset:\n"
            "category: 随笔\nsummary: 句子\n---  \t\n正文 A_2\n---\n尾行", encoding="utf8")
        (directory / "empty.md").write_text("---\ndraft: true\n---", encoding="utf8")
        settings = replace(self.settings, sources=directory)
        self.assertEqual([entry["slug"] for entry in registry(settings)], ["note"])
        self.assertEqual(import_posts(settings, directory), (1, 0))
        note = self.client.get("/api/posts/note").json()
        self.assertEqual(note["style_preset"], "paper")
        self.assertEqual(note["related_projects"], [])
        self.assertEqual(note["created_at"], "2026-12-01T00:00:00.000+00:00")
        self.assertEqual(note["content_md"], "正文 A_2\n---\n尾行")
        self.assertEqual(self.client.get("/api/posts").json()[0]["word_count"], 5)

    def test_retired_placeholder_can_be_reclaimed_without_touching_current_posts(self):
        manifest = self.settings.db.with_name("static-posts.json")
        manifest.write_text('[{"slug":"cloud","title":"旧文","date":"2026-10-01"}]', encoding="utf8")
        settings = replace(self.settings, manifest=manifest)
        with TestClient(create_app(settings)) as client:
            self.assertEqual(client.post("/api/studio/posts", headers=self.admin, json=POST).status_code, 409)
            client.post("/api/posts/cloud/comments", json=MESSAGE)
            client.post("/api/posts/cloud/like")
            previous = client.get("/api/posts/cloud").json()
        manifest.write_text("[]", encoding="utf8")
        with TestClient(create_app(settings)) as client:
            claimed = client.post("/api/studio/posts", headers=self.admin, json={**POST, "content_md": "云"})
            self.assertEqual(claimed.status_code, 201, claimed.text)
            self.assertEqual((claimed.json()["id"], claimed.json()["likes"]), (previous["id"], 1))
            self.assertEqual(len(client.get("/api/posts/cloud/comments").json()), 1)
            self.assertEqual(client.get("/api/posts").json()[0]["word_count"], 1)
            self.assertEqual(client.post("/api/studio/posts", headers=self.admin, json=POST).status_code, 409)
            self.assertEqual(client.get("/api/posts/cloud").json()["content_md"], "云")

    def test_real_article_library_in_isolation(self):
        source = Path(__file__).resolve().parents[2] / "src/content/blog"
        if not source.is_dir():
            self.skipTest("未随独立后端分发静态文库")
        settings = replace(self.settings, sources=source)
        added, skipped = import_posts(settings, source)
        self.assertEqual(skipped, 0)
        self.assertEqual(import_posts(settings, source), (0, added))
        self.assertEqual(len(self.client.get("/api/posts").json()), added)

    def test_static_sources_and_manifest_reject_invalid_paths(self):
        source = self.settings.db.parent / "articles"
        source.mkdir()
        text = "---\ntitle: 静态\npubDate: 2026-01-01\ntags: []\nsummary: S\ncategory: 分类\n---\n正文"
        settings = replace(self.settings, sources=source)
        (source / "tea.md").write_text(text, encoding="utf8")
        (source / "nested").mkdir()
        bad = source / "nested/tea.md"
        bad.write_text(text, encoding="utf8")
        with self.assertRaisesRegex(ValueError, "单层.*nested.*tea.md"):
            import_posts(settings, source)
        bad.unlink()
        for name, content in [("read.md", text), ("other.md", text.replace("title:", "slug: read\ntitle:"))]:
            invalid = source / name
            invalid.write_text(content, encoding="utf8")
            with self.assertRaisesRegex(ValueError, "/blog/read/"):
                registry(settings)
            invalid.unlink()
        manifest = self.settings.db.with_name("static-posts.json")
        for slugs in (["read"], ["a" * 97], ["a/b"], ["tea", "tea"]):
            manifest.write_text(json.dumps([{"slug": s, "title": "T", "date": "2026-01-01"} for s in slugs]),
                                encoding="utf8")
            with self.assertRaisesRegex(ValueError, "static-posts.json"):
                registry(replace(settings, manifest=manifest))
        self.assertEqual(self.publish(slug="read")["slug"], "read")
        self.assertEqual(self.client.get("/api/posts/read").status_code, 200)

    def test_static_dates_resync_only_placeholders_and_keep_online_created_at(self):
        manifest = self.settings.db.with_name("static-posts.json")
        settings = replace(self.settings, manifest=manifest)

        def sync(day):
            manifest.write_text(json.dumps([{"slug": "tea", "title": "静态", "date": day}]), encoding="utf8")
            initialize(settings)
            with closing(connect(settings.db)) as db:
                return dict(db.execute("SELECT * FROM posts WHERE slug='tea'").fetchone())

        self.assertEqual(sync("2026-12-11")["created_at"], "2026-12-11T00:00:00.000+00:00")
        second = sync("2026-12-12T06:30:00+08:00")
        self.assertEqual(second["created_at"], "2026-12-11T22:30:00.000+00:00")
        self.assertNotEqual(second["created_at"], second["updated_at"])
        source = self.settings.db.parent / "import"
        source.mkdir()
        (source / "tea.md").write_text(
            "---\ntitle: 在线\npubDate: 2026-12-12T06:30:00+08:00\ntags: []\nsummary: S\ncategory: 茶\n---\n文字",
            encoding="utf8",
        )
        self.assertEqual(import_posts(settings, source), (1, 0))
        self.assertEqual(sync("2027-01-01")["created_at"], second["created_at"])
        edit = self.client.put("/api/studio/posts/tea", headers=self.admin, json={**POST, "slug": "tea"}).json()
        self.assertEqual(edit["created_at"], second["created_at"])
        again = sync("2027-02-01")
        self.assertEqual(again["updated_at"], edit["updated_at"])
        self.assertEqual(again["title"], POST["title"])

    def test_static_reimport_same_date_rejects_stale_edit_and_delete(self):
        root = self.settings.db.parent / "blog"
        root.mkdir()
        source = root / "cloud.md"
        front = "---\ntitle: 云\npubDate: 2021-02-03\ncategory: 开发\nsummary: 摘要\n---\n"
        source.write_text(front + "旧正文", encoding="utf8")
        settings = replace(self.settings, sources=root)
        url = "/api/studio/posts/cloud"
        frozen = "2030-01-01T00:00:00.000+00:00"
        with (
            patch("app.db.timestamp", return_value=frozen),
            patch("app.routes.studio.timestamp", return_value=frozen),
            patch("scripts.import_static_posts.timestamp", return_value=frozen),
            TestClient(create_app(settings)) as client,
        ):
            self.assertEqual(import_posts(settings, root), (1, 0))
            old = client.get(url, headers=self.admin).json()
            stale = {"expected_updated_at": old["updated_at"]}
            self.assertEqual(client.delete(url, headers=self.admin, params=stale).status_code, 204)
            placeholder = client.get("/api/posts/cloud").json()
            self.assertEqual(old["updated_at"], "2030-01-01T00:00:00.001+00:00")
            self.assertEqual(placeholder["updated_at"], "2030-01-01T00:00:00.002+00:00")
            source.write_text(front + "新正文", encoding="utf8")
            self.assertEqual(import_posts(settings, root), (1, 0))
            post = client.get(url, headers=self.admin).json()
            self.assertEqual(post["id"], old["id"])
            self.assertEqual(post["updated_at"], "2030-01-01T00:00:00.003+00:00")
            self.assertEqual(post["created_at"], "2021-02-03T00:00:00.000+00:00")
            for result in [client.put(url, headers=self.admin, json={**POST, **stale}),
                           client.delete(url, headers=self.admin, params=stale)]:
                self.assertEqual(result.status_code, 409)
                self.assertEqual(result.json()["detail"]["code"], "VERSION_CONFLICT")
                self.assertEqual(result.json()["detail"]["server_post"], post)
            self.assertEqual(client.get("/api/posts/cloud").json()["content_md"], "新正文")
            feed = ET.fromstring(client.get("/api/rss.xml").content)
            self.assertEqual(parsedate_to_datetime(feed.findtext("channel/item/pubDate")),
                             datetime(2021, 2, 3, tzinfo=UTC))
            current = {**POST, "expected_updated_at": post["updated_at"]}
            self.assertEqual(client.put(url, headers=self.admin, json=current).status_code, 200)

    def test_static_registry_conflicting_draft_aborts_entire_sync(self):
        draft = self.publish(status="draft", content_md="私人草稿")
        manifest = self.settings.db.with_name("static-posts.json")
        settings = replace(self.settings, manifest=manifest)
        entries = [{"slug": s, "title": "静态文", "date": "2025-01-01"} for s in ("sun", "tea", "cloud")]
        manifest.write_text(json.dumps(entries[:1]), encoding="utf8")
        initialize(settings)
        manifest.write_text(json.dumps(entries[1:]), encoding="utf8")
        with self.assertRaisesRegex(ValueError, "草稿.*cloud"):
            initialize(settings)
        self.assertEqual(self.client.get("/api/studio/posts/cloud", headers=self.admin).json(), draft)
        self.assertEqual(self.client.get("/api/posts/cloud").status_code, 404)
        self.assertEqual(self.client.get("/api/posts/tea").status_code, 404)
        self.assertEqual(self.client.get("/api/posts/sun").status_code, 200)

    def test_concurrent_import_upgrades_once_and_rolls_back_failed_batch(self):
        root = self.settings.db.parent / "articles"
        root.mkdir()
        text = "---\ntitle: 手记\npubDate: 2026-01-01\ntags: []\nsummary: S\ncategory: 茶\n---\n静态正文"
        for name in ["aaa", "bbb"]:
            (root / (name + ".md")).write_text(text, encoding="utf8")
        settings = replace(self.settings, sources=root)
        initialize(settings)
        with closing(connect(settings.db)) as db:
            db.executescript("""
                CREATE TRIGGER fail_second BEFORE UPDATE OF content_md ON posts WHEN NEW.slug='bbb'
                BEGIN SELECT RAISE(ABORT, 'fail second'); END;
            """)
            with self.assertRaisesRegex(sqlite3.IntegrityError, "fail second"):
                import_posts(settings, root)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM posts WHERE content_md IS NOT NULL").fetchone()[0], 0)
            db.execute("DROP TRIGGER fail_second")
        with ThreadPoolExecutor(max_workers=2) as workers:
            results = list(workers.map(lambda _: import_posts(settings, root), range(2)))
        self.assertEqual(sorted(results), [(0, 2), (2, 0)])
        changed = {**POST, "slug": "aaa", "content_md": "线上编辑"}
        url = "/api/studio/posts/aaa"
        saved = self.client.put(url, headers=self.admin, json=changed).json()
        self.assertEqual(import_posts(settings, root), (0, 2))
        self.assertEqual(self.client.get(url, headers=self.admin).json(), saved)

    def production_settings(self, site_url="https://site.example", **changes):
        manifest = self.settings.db.parent / "static-posts.json"
        manifest.write_text("[]", encoding="utf-8")
        manifest.with_name("kumoma-mode.json").write_text(
            json.dumps({"mode": "demo", "origin": site_url.rstrip("/")}), encoding="utf-8")
        return replace(self.settings, production=True, manifest=manifest, site_url=site_url, **changes)

    def test_production_load_requires_canonical_hash_and_trusted_site_origin(self):
        stored = hash_password("a test password only")
        env = {"KUMOMA_ENV": "production", "KUMOMA_ADMIN_PASSWORD": stored,
               "KUMOMA_JWT_SECRET": self.settings.secret, "KUMOMA_SITE_URL": "https://trusted.example/",
               "KUMOMA_VISITOR_SECRET": secrets.token_urlsafe(48)}
        def config(**override):
            with patch.dict("os.environ", {**env, **override}, clear=True), patch("app.config.dotenv_values", return_value={}):
                return Settings.load()
        for value in ["a test password only", "scrypt$00$00", stored[:-1], stored + "0",
                      "scrypt$" + "A" * 32 + "$" + "0" * 64, stored[:-1] + "Z"]:
            with self.assertRaisesRegex(RuntimeError, "hash_password.py"):
                config(KUMOMA_ADMIN_PASSWORD=value)
        for value in ("", "trusted.example", "https://bad.example/path", "https://a:b@trusted.example"):
            with self.assertRaisesRegex((RuntimeError, ValueError), "KUMOMA_SITE_URL"):
                config(KUMOMA_SITE_URL=value)
        self.assertEqual(config(KUMOMA_ENV="development", KUMOMA_ADMIN_PASSWORD="test").password, "test")
        settings = config()
        self.assertEqual(settings.visitor_key, env["KUMOMA_VISITOR_SECRET"])
        with TestClient(create_app(self.production_settings(settings.site_url))) as client:
            feed = client.get("/api/rss.xml", headers={"Host": "untrusted.example"})
            self.assertEqual(feed.status_code, 200)
            self.assertIn("https://trusted.example", feed.text)
            self.assertNotIn("untrusted.example", feed.text)

    def test_visitor_secret_trim_fallback_and_production_boundaries(self):
        stored = hash_password("test password only")
        env = {"KUMOMA_ENV": "production", "KUMOMA_ADMIN_PASSWORD": stored,
               "KUMOMA_JWT_SECRET": self.settings.secret, "KUMOMA_SITE_URL": "https://trusted.example"}

        def load(value, mode="production"):
            with patch.dict("os.environ", {**env, "KUMOMA_ENV": mode, "KUMOMA_VISITOR_SECRET": value}, clear=True), \
                    patch("app.config.dotenv_values", return_value={}):
                return Settings.load()

        self.assertEqual(load("   \t ").visitor_key, self.settings.secret)
        self.assertEqual(load(self.settings.secret).visitor_key, self.settings.secret)
        self.assertEqual(load("  " + "云" * 10 + "ab ").visitor_key, "云" * 10 + "ab")
        self.assertEqual(load(" short ", "development").visitor_key, "short")
        for bad in ("x" * 31 + " ", "云" * 10 + "a", "  " + stored):
            with self.assertRaisesRegex(RuntimeError, "KUMOMA_VISITOR_SECRET"):
                load(bad)

    def test_production_policy_and_cors(self):
        settings = self.production_settings(origins=("https://site.example",))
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
        with patch("app.security.monotonic", return_value=0) as clock:
            self.assertEqual(self.client.post(url).json()["likes"], 1)
            clock.return_value = 1
            self.assertEqual(self.client.post(url).json(), {"likes": 1, "liked": True})
            for _ in range(28):
                self.assertEqual(self.client.post(url).json()["likes"], 1)
            self.assertEqual(self.client.post(url).status_code, 429)
            clock.return_value = 2
            with TestClient(self.client.app, client=("192.0.2.10", 50001)) as second:
                self.assertEqual(second.post(url).json()["likes"], 2)
            clock.return_value = 61
            self.assertEqual(self.client.post(url).json(), {"likes": 2, "liked": True})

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

    def test_delete_checks_list_version_and_preserves_comments(self):
        self.publish()
        url = "/api/studio/posts/cloud"
        listing = self.client.get("/api/studio/posts", headers=self.admin).json()[0]
        comments = "/api/posts/cloud/comments"
        comment = self.client.post(comments, json=MESSAGE).json()
        updated = self.client.put(url, headers=self.admin, json={**POST, "content_md": "另一端的正文"}).json()

        def remove(version):
            return self.client.delete(url, headers=self.admin, params={"expected_updated_at": version})

        rejected = remove(listing["updated_at"])
        self.assertEqual(rejected.status_code, 409)
        detail = rejected.json()["detail"]
        self.assertEqual(detail["code"], "VERSION_CONFLICT")
        self.assertEqual(detail["server_updated_at"], updated["updated_at"])
        self.assertEqual(detail["server_post"], updated)
        self.assertEqual(self.client.get(url, headers=self.admin).json(), updated)
        self.assertTrue(comment.pop("delete_token"))
        self.assertEqual(self.client.get(comments).json(), [comment])
        refreshed = self.client.get("/api/studio/posts", headers=self.admin).json()[0]
        self.assertEqual(remove(refreshed["updated_at"]).status_code, 204)
        self.assertEqual(self.client.get(url, headers=self.admin).status_code, 404)
        self.assertEqual(self.client.get("/api/studio/comments", headers=self.admin).json(), [])

    def test_conflict_then_explicit_draft_never_public(self):
        old = self.publish(status="draft")
        url = "/api/studio/posts/cloud"
        current = self.client.put(url, headers=self.admin, json={**POST, "status": "draft"}).json()
        rejected = self.client.put(url, headers=self.admin, json={**POST, "expected_updated_at": old["updated_at"]})
        self.assertEqual(rejected.status_code, 409)
        self.assertEqual(self.client.get(url, headers=self.admin).json(), current)
        draft = {**POST, "status": "draft", "expected_updated_at": current["updated_at"], "content_md": "本地正文"}
        self.assertEqual(self.client.put(url, headers=self.admin, json=draft).status_code, 200)
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(tuple(db.execute("SELECT status,content_md FROM posts").fetchone()), ("draft", "本地正文"))
        self.assertEqual(self.client.get("/api/posts").json(), [])
        self.assertEqual(self.client.get("/api/posts/cloud").status_code, 404)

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
        self.assertEqual(self.client.post(url + "/like").json(), {"likes": 1, "liked": True})
        self.assertEqual(self.client.post(url + "/like").json(), {"likes": 1, "liked": True})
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
            self.assertEqual(media["filename"], media["url"].rsplit("/", 1)[1])
            self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(),
                             [dict(media, filename="demo." + ext)])
            path = "/api/studio/media/" + str(media["id"])
            self.assertEqual(self.client.delete(path, headers=self.admin).status_code, 204)
            self.assertEqual(self.client.get(media["url"]).status_code, 404)

    def test_old_lists_cannot_target_reused_ids(self):
        # 模拟原 schema，不重建已经部署的表，确保真的复用了相同的 id。
        legacy = replace(self.settings, db=self.settings.db.with_name("old.db"))
        with closing(connect(legacy.db)) as db:
            db.executescript(SCHEMA.replace(" AUTOINCREMENT", ""))
        with TestClient(create_app(legacy)) as client:
            admin = self.admin
            self.assertEqual(client.post("/api/studio/posts", headers=admin, json=POST).status_code, 201)

            def upload():
                response = client.post("/api/studio/upload", headers=admin,
                                       files={"file": ("test.png", picture(), "image/png")})
                self.assertEqual(response.status_code, 201)
                return client.get("/api/studio/media", headers=admin).json()[0]

            first = upload()
            url = "/api/studio/media/" + str(first["id"])
            old = {"expected_url": first["url"]}
            self.assertEqual(client.delete(url, headers=admin, params=old).status_code, 204)
            second = upload()
            self.assertEqual(first["id"], second["id"])
            self.assertNotEqual(first["url"], second["url"])
            self.assertEqual(client.delete(url, headers=admin, params=old).status_code, 409)
            self.assertEqual(client.get(second["url"]).status_code, 200)
            self.assertEqual(client.get("/api/studio/media", headers=admin).json(), [second])

            for kind, endpoint, data in (
                ("notes", "/api/studio/notes", {"content": "微动态"}),
                ("guestbook", "/api/guestbook", MESSAGE),
                ("comments", "/api/posts/cloud/comments", MESSAGE),
            ):
                with self.subTest(kind=kind):
                    module = "studio" if kind == "notes" else "public"
                    with patch(f"app.routes.{module}.timestamp", return_value="2024-01-01T00:00:00.000+00:00"):
                        row = client.post(endpoint, headers=admin, json=data).json()
                    path = "/api/studio/" + kind + "/" + str(row["id"])
                    stale = {"expected_created_at": row["created_at"]}
                    self.assertEqual(client.delete(path, headers=admin, params=stale).status_code, 204)
                    other = client.post(endpoint, headers=admin, json={**data, "content": "另一条"}).json()
                    self.assertEqual(row["id"], other["id"])
                    self.assertNotEqual(row["created_at"], other["created_at"])
                    fresh = {"expected_created_at": other["created_at"]}
                    if kind == "guestbook":
                        self.assertEqual(client.patch(path + "/pin", headers=admin, params=stale).status_code, 409)
                        self.assertFalse(client.get(endpoint).json()[0]["is_pinned"])
                        self.assertTrue(client.patch(path + "/pin", headers=admin, params=fresh).json()["is_pinned"])
                    self.assertEqual(client.delete(path, headers=admin, params=stale).status_code, 409)
                    listing = client.get("/api/notes" if kind == "notes" else endpoint).json()
                    self.assertEqual(listing[0]["content"], "另一条")
                    self.assertEqual(client.delete(path, headers=admin, params=fresh).status_code, 204)

    def test_new_tables_do_not_recycle_ids(self):
        with closing(connect(self.settings.db)) as db:
            for name in ("media_assets", "guestbook", "notes", "post_comments"):
                ddl = db.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone()[0]
                self.assertIn("AUTOINCREMENT", ddl)
        note = "/api/studio/notes"
        old = self.client.post(note, headers=self.admin, json={"content": "旧"}).json()
        self.assertEqual(self.client.delete(f'{note}/{old["id"]}', headers=self.admin).status_code, 204)
        new = self.client.post(note, headers=self.admin, json={"content": "新"}).json()
        self.assertGreater(new["id"], old["id"])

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
            self.assertEqual(client.get("/api/posts").json()[0]["word_count"], 1)
            self.assertEqual(client.get("/api/posts/tea").json()["likes"], 1)
            url = "/api/studio/posts/tea"
            old = client.get("/api/studio/posts", headers=self.admin).json()[0]
            edit = client.put(url, json={**POST, "slug": "tea", "content_md": "在线新版"}, headers=self.admin)
            self.assertEqual(edit.status_code, 200)
            for version, expected in [(old["updated_at"], 409), (edit.json()["updated_at"], 204)]:
                deleted = client.delete(url, headers=self.admin, params={"expected_updated_at": version})
                self.assertEqual(deleted.status_code, expected)
                if expected == 409:
                    self.assertEqual(deleted.json()["detail"]["server_post"], edit.json())
                    self.assertEqual(client.get(url, headers=self.admin).json()["content_md"], "在线新版")
                    self.assertEqual(len(client.get("/api/posts/tea/comments").json()), 1)
            self.assertTrue(client.get("/api/posts/tea").json()["is_static"])
            with closing(connect(self.settings.db)) as db:
                self.assertEqual(db.execute("SELECT word_count FROM posts WHERE slug='tea'").fetchone()[0], 0)
            self.assertEqual(len(client.get("/api/posts/tea/comments").json()), 1)
            # 旧调用方未提供版本时仍能移除在线副本，并保留静态文章及评论。
            self.assertEqual(import_posts(settings, source), (1, 0))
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

    def test_online_ranking_survives_rename_and_archives_unpublished_or_deleted_rows(self):
        def visit(slug):
            return self.client.post("/api/metrics/view", json={
                "path": "/blog/read/?slug=" + slug, "kind": "blog", "title": "访客旧标题",
            }).json()["counted"]

        def stats():
            return self.client.get("/api/studio/stats", headers=self.admin).json()

        original = self.publish(slug="茶")
        endpoint = "/api/studio/posts/"
        changed = {**POST, "title": "新标题", "slug": "云"}
        with patch("app.security.monotonic", return_value=0) as clock:
            self.assertTrue(visit("茶"))
            edit = self.client.put(endpoint + "茶", headers=self.admin, json=changed)
            self.assertEqual(edit.status_code, 200, edit.text)
            self.assertFalse(visit("云"))
            self.assertEqual(stats()["top_posts"], [
                {"path": "/blog/read/?slug=%E4%BA%91", "title": "新标题", "views": 1},
            ])
            self.publish(slug="茶", title="另一篇")
            self.assertTrue(visit("茶"))
            clock.return_value = 600
            self.assertTrue(visit("云"))
        self.assertEqual(stats()["top_posts"], [
            {"path": "/blog/read/?slug=%E4%BA%91", "title": "新标题", "views": 2},
            {"path": "/blog/read/?slug=%E8%8C%B6", "title": "另一篇", "views": 1},
        ])
        with closing(connect(self.settings.db)) as db:
            path = db.execute("SELECT path FROM page_views WHERE views=2").fetchone()[0]
            self.assertEqual(path, f"post:{original['id']}:{original['created_at']}")
        url = endpoint + "云"
        hidden = {**changed, "status": "draft", "title": "私人草稿标题"}
        self.assertEqual(self.client.put(url, headers=self.admin, json=hidden).status_code, 200)
        archived = {"path": None, "title": "新标题", "views": 2, "archived": True}
        self.assertEqual(stats()["top_posts"][0], archived)
        self.assertEqual(self.client.put(url, headers=self.admin, json=changed).status_code, 200)
        self.assertEqual(stats()["top_posts"][0]["path"], "/blog/read/?slug=%E4%BA%91")
        self.assertEqual(self.client.delete(url, headers=self.admin).status_code, 204)
        self.assertEqual(stats()["top_posts"][0], archived)
        self.assertEqual(stats()["total_views"], 3)

    def test_legacy_online_paths_are_never_reassigned_and_static_links_follow_manifest(self):
        self.publish(title="新云")
        manifest = self.settings.db.with_name("static-posts.json")
        manifest.write_text('[{"slug":"tea","title":"静态手记","date":"2026-01-01"}]', encoding="utf8")
        settings = replace(self.settings, manifest=manifest)
        with closing(connect(settings.db)) as db, db:
            db.execute("INSERT INTO page_views VALUES(?,?,?,?,?)",
                       ("/blog/read/?slug=cloud", metrics.today().isoformat(), "blog", "旧云", 5))
        with TestClient(create_app(settings)) as client:
            for path in ["/blog/read/?slug=cloud", "/blog/tea/"]:
                self.assertTrue(client.post("/api/metrics/view", json={
                    "path": path, "kind": "blog", "title": "临时标题",
                }).json()["counted"])
            result = client.get("/api/studio/stats", headers=self.admin).json()
            self.assertEqual(result["total_views"], 7)
            self.assertEqual(sum(d["views"] for d in result["daily"]), 7)
            self.assertEqual(result["top_posts"][0],
                             {"title": "旧云", "path": None, "views": 5, "archived": True})
            self.assertIn({"title": "新云", "path": "/blog/read/?slug=cloud", "views": 1},
                          result["top_posts"])
            self.assertIn({"title": "静态手记", "path": "/blog/tea/", "views": 1}, result["top_posts"])
        manifest.write_text("[]", encoding="utf8")
        with TestClient(create_app(settings)) as client:
            result = client.get("/api/studio/stats", headers=self.admin).json()
            self.assertIn({"title": "静态手记", "path": None, "views": 1, "archived": True},
                          result["top_posts"])

    def test_frozen_creation_clock_separates_recycled_post_ids_even_after_restart(self):
        url = "/api/studio/posts/cloud"
        metric = {"kind": "blog", "path": "/blog/read/?slug=cloud", "title": "云"}
        like = "/api/posts/cloud/like"
        with patch("app.routes.studio.timestamp", return_value="2030-01-02T03:04:05.000+00:00"):
            old = self.publish()
            self.assertTrue(self.client.post("/api/metrics/view", json=metric).json()["counted"])
            self.assertEqual(self.client.post(like).status_code, 200)
            version = self.client.put(url, json=POST, headers=self.admin).json()["updated_at"]
            self.assertEqual(self.client.delete(url, headers=self.admin).status_code, 204)
            initialize(self.settings)
            fresh = self.publish(title="新文章")
            self.assertEqual(fresh["id"], old["id"])
            self.assertGreater(fresh["created_at"], version)
            self.assertEqual(fresh["published_at"], fresh["created_at"])
            self.assertTrue(self.client.post("/api/metrics/view", json=metric).json()["counted"])
            self.assertEqual(self.client.post(like).status_code, 200)
            self.assertEqual(self.client.post(like).json(), {"likes": 1, "liked": True})
            self.assertEqual(self.client.delete(url, headers=self.admin,
                                                params={"expected_updated_at": version}).status_code, 409)
            rows = self.client.get("/api/studio/stats", headers=self.admin).json()["top_posts"]
            self.assertEqual(len(rows), 2)
            self.assertEqual([r["views"] for r in rows], [1, 1])
            self.assertEqual(sum(r.get("archived", False) for r in rows), 1)

    def test_likes_follow_identity_on_rename_without_blocking_new_owner_of_slug(self):
        self.publish()
        url = "/api/posts/cloud/like"
        with patch("app.security.monotonic", return_value=0) as clock:
            self.assertEqual(self.client.post(url).status_code, 200)
            self.assertEqual(self.client.put("/api/studio/posts/cloud", headers=self.admin,
                                             json={**POST, "slug": "wind"}).status_code, 200)
            self.publish()
            self.assertEqual(self.client.post(url).status_code, 200)
            self.assertEqual(self.client.post("/api/posts/wind/like").json(), {"likes": 1, "liked": True})
            clock.return_value = 60
            self.assertEqual(self.client.post("/api/posts/wind/like").json(), {"likes": 1, "liked": True})

    def test_first_publication_orders_feed_and_list_without_bumping_edits_or_reposts(self):
        def when(day):
            return f"2026-04-{day:02d}T12:00:00.000+00:00"

        def edit(status, day):
            with patch("app.routes.studio.timestamp", return_value=when(day)):
                result = self.client.put("/api/studio/posts/cloud", headers=self.admin,
                                         json={**POST, "status": status, "title": "首次发布"})
                self.assertEqual(result.status_code, 200)
                return result.json()

        with patch("app.routes.studio.timestamp", return_value=when(1)):
            early = self.publish(status="draft")
        self.assertIsNone(early["published_at"])
        self.assertIsNone(edit("draft", 2)["published_at"])
        with patch("app.routes.studio.timestamp", return_value=when(3)):
            before = self.publish(slug="before", title="先公开")
        self.assertEqual(before["published_at"], when(3))
        published = edit("published", 4)
        self.assertEqual(published["created_at"], when(1))
        self.assertEqual(published["published_at"], when(4))
        self.assertEqual(self.client.get("/api/posts/cloud").json()["published_at"], when(4))
        listing = self.client.get("/api/posts").json()
        self.assertEqual([(p["slug"], p["published_at"]) for p in listing],
                         [("cloud", when(4)), ("before", when(3))])
        with patch("app.routes.studio.timestamp", return_value=when(5)):
            self.publish(slug="after", title="后公开")
        for day, state in enumerate(("published", "draft", "published"), start=6):
            self.assertEqual(edit(state, day)["published_at"], when(4))
        self.assertEqual([p["slug"] for p in self.client.get("/api/posts").json()],
                         ["after", "cloud", "before"])
        feed = ET.fromstring(self.client.get("/api/rss.xml").content).findall("channel/item")
        self.assertEqual([e.findtext("title") for e in feed], ["后公开", "首次发布", "先公开"])
        self.assertEqual(parsedate_to_datetime(feed[1].findtext("pubDate")), datetime.fromisoformat(when(4)))

    def test_published_at_migration_is_idempotent_and_preserves_draft_null(self):
        original = self.publish()
        self.publish(slug="never", status="draft")
        with closing(connect(self.settings.db)) as db, db:
            db.execute("DROP INDEX published_online")
            db.execute("ALTER TABLE posts DROP COLUMN published_at")
            db.execute("CREATE INDEX published_online ON posts(created_at DESC, id DESC) "
                       "WHERE status='published' AND content_md IS NOT NULL")
        initialize(self.settings)
        with closing(connect(self.settings.db)) as db, db:
            self.assertEqual(dict(db.execute("SELECT slug,published_at FROM posts")),
                             {"cloud": original["created_at"], "never": None})
            self.assertIn("COALESCE", db.execute("SELECT sql FROM sqlite_master WHERE name='published_online'")
                          .fetchone()[0])
            db.execute("UPDATE posts SET published_at='2030-04-01T00:00:00.000+00:00' WHERE slug='cloud'")
        initialize(self.settings)
        self.assertEqual(self.client.get("/api/posts/cloud").json()["published_at"],
                         "2030-04-01T00:00:00.000+00:00")

    def test_import_dates_survive_deletion_and_reuse_with_another_article(self):
        root = self.settings.db.parent / "sources"
        root.mkdir()
        source = root / "note.md"
        date_value = "2022-05-01T08:00:00+08:00"

        def migrate(title):
            source.write_text(f"---\ntitle: {title}\npubDate: {date_value}\nsummary: x\ncategory: y\n---\n正文",
                              encoding="utf8")
            self.assertEqual(import_posts(self.settings, root), (1, 0))
            post = self.client.get("/api/posts/note").json()
            self.assertEqual(post["created_at"], "2022-05-01T00:00:00.000+00:00")
            self.assertEqual(post["published_at"], post["created_at"])
            return post

        old = migrate("旧文")
        self.assertEqual(self.client.post("/api/posts/note/like").status_code, 200)
        self.assertEqual(self.client.delete("/api/studio/posts/note", headers=self.admin).status_code, 204)
        new = migrate("新文")
        self.assertNotEqual(old["id"], new["id"])
        self.assertEqual(self.client.post("/api/posts/note/like").status_code, 200)

    def test_static_import_preflight_aggregates_conflicts_before_any_database_write(self):
        original = self.publish(slug="read")
        folder = self.settings.db.parent / "collection"
        folder.mkdir()
        for filename, slug in [("good", "good"), ("read", "read"), ("alias", "read"),
                               ("one", "shared"), ("two", "shared")]:
            (folder / (filename + ".md")).write_text(
                f"---\nslug: {slug}\ntitle: 启程\npubDate: 2023-01-01\nsummary: x\ncategory: y\n---\n正文",
                encoding="utf8",
            )
        (folder / "broken.md").write_text("---\ntitle: [\n---\n正文", encoding="utf8")
        (folder / "missing.md").write_text("---\ntitle: 标题\n---\n正文", encoding="utf8")
        with patch("scripts.import_static_posts.initialize") as init, self.assertRaises(ValueError) as failed:
            import_posts(self.settings, folder)
        init.assert_not_called()
        for item in ("read.md", "alias.md", "one.md", "two.md", "broken.md", "missing.md",
                     "仅用于静态文章迁移", "kumoma.db", "移除/改名"):
            self.assertIn(item, str(failed.exception))
        self.assertEqual(self.client.get("/api/posts/read").json(), {**original, "liked": False})
        self.assertEqual(self.client.get("/api/posts/good").status_code, 404)

    def test_view_dedup_expiry_and_anonymity(self):
        self.publish(slug="茶", title="焙茶")
        self.publish()
        view = {"path": "/blog/read/?slug=茶", "title": "焙茶", "kind": "blog"}
        url = "/api/metrics/view"
        with patch("app.security.monotonic", return_value=0) as clock:
            first = self.client.post(url, json=view)
            self.assertTrue(first.json()["counted"])
            self.assertNotIn("set-cookie", first.headers)
            clock.return_value = 599.999
            same = self.client.post(url, json={**view, "path": "/blog/read/?slug=%e8%8c%b6"})
            self.assertFalse(same.json()["counted"])
            self.assertTrue(self.client.post(url, json={**view, "path": "/blog/read/?slug=cloud"}).json()["counted"])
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
        view = {"path": "/", "title": "首页", "kind": "page"}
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
        initial = self.client.put(url, headers=self.admin, json=now).json()
        self.assertEqual(initial, {**now, "updated_at": initial["updated_at"]})
        for change in [{"progress": -1}, {"stars": 0}, {"stars": 6}, {"gameProgress": 101},
                       {"anime": " "}, {"game": "茶" * 65}, {"invalid": True}, {"progress": True}]:
            bad = self.client.put(url, headers=self.admin, json={**now, **change})
            self.assertEqual(bad.status_code, 422)
        self.assertEqual(self.client.get("/api/site-now").json(), initial)
        now.update(progress=33)
        updated = self.client.put(url, headers=self.admin, json=now).json()
        self.assertEqual(updated, {**now, "updated_at": updated["updated_at"]})
        self.assertGreater(updated["updated_at"], initial["updated_at"])
        with TestClient(create_app(self.settings)) as client:
            self.assertEqual(client.get("/api/site-now").json(), updated)
        with closing(connect(self.settings.db)) as conn:
            self.assertEqual(conn.execute("SELECT count(*) FROM site_settings").fetchone()[0], 1)

    def test_site_now_first_save_and_updates_require_matching_revision_when_supplied(self):
        body = {"focus": "开发中", "progress": 10, "game": "旅程", "gameProgress": 5, "anime": "云上", "stars": 4}
        version = None
        for round_no in (1, 2):
            barrier = Barrier(2)

            def save(game):
                payload = {**body, "game": game, "expected_updated_at": version}
                barrier.wait(timeout=5)
                return self.client.put("/api/studio/site-now", json=payload, headers=self.admin)

            with (
                patch("app.routes.studio.timestamp", return_value="2025-01-01T00:00:00.000+00:00"),
                ThreadPoolExecutor(max_workers=2) as pool,
            ):
                results = list(pool.map(save, [f"甲{round_no}", f"乙{round_no}"]))
            success, conflict = sorted(results, key=lambda r: r.status_code)
            self.assertEqual((success.status_code, conflict.status_code), (200, 409))
            self.assertIn("刷新", conflict.json()["detail"])
            current = self.client.get("/api/site-now").json()
            self.assertEqual(current, success.json())
            self.assertNotIn("expected_updated_at", current)
            self.assertGreater(current["updated_at"], version or "")
            version = current["updated_at"]

    def test_backup_filenames_fit_utf8_limit_and_reimport_with_original_slugs(self):
        slugs = ["云" * n for n in (84, 85, 96)] + ["云" * 95 + "隙", "𠀀" * 96, "con"]
        for slug in slugs:
            self.publish(slug=slug)
        folder = self.settings.db.parent / "restore"
        response = self.client.get("/api/studio/backup.zip", headers=self.admin)
        with ZipFile(BytesIO(response.content)) as archive:
            names = [Path(name).name for name in archive.namelist() if name.startswith("posts/")]
            self.assertEqual(len(set(names)), len(slugs))
            self.assertIn(slugs[0] + ".md", names)
            self.assertNotIn("con.md", names)
            for name in names:
                self.assertLessEqual(len(name.encode("utf8")), 255)
            archive.extractall(folder)
        restored = replace(self.settings, db=folder / "fresh.db", sources=folder / "posts")
        self.assertEqual(import_posts(restored, restored.sources), (len(slugs), 0))
        with closing(connect(restored.db)) as db:
            self.assertEqual({r["slug"] for r in db.execute("SELECT slug FROM posts")}, set(slugs))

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

    def test_limiter_expiry_before_capacity_and_login_isolation(self):
        limiter = RateLimiter(capacity=2)
        with patch("app.security.monotonic", return_value=0) as clock:
            limiter.take(("long",), 1, 600)
            limiter.take(("short",), 1, 1)
            clock.return_value = 2
            limiter.take(("new",), 1, 60)
            self.assertEqual(limiter.try_take(("long",), 1, 600), 598)
            self.assertNotIn(("short",), limiter.events)
            limiter.take(("another",), 1, 60)
            self.assertEqual(len(limiter.events), 2)
            self.assertNotIn(("new",), limiter.events)
            clock.return_value = 600
            self.assertEqual(limiter.try_take(("long",), 1, 600), 0)

        state = self.client.app.state
        self.assertIsNot(state.limiter, state.login_limiter)
        state.limiter = RateLimiter(capacity=2)
        state.login_limiter.take(("login", "fixture"), 1)
        self.publish(status="draft")
        for slug in ("absent", "cloud", "another"):
            self.assertEqual(self.client.post(f"/api/posts/{slug}/like").status_code, 404)
        self.assertEqual(len(state.limiter.events), 1)
        self.assertEqual(next(iter(state.limiter.events))[0], "likes")
        for i in range(5):
            state.limiter.take(("other", i), 1)
        self.assertGreater(state.login_limiter.try_take(("login", "fixture"), 1, 60), 0)
        with patch("app.security.ip_hash", return_value="budget"):
            state.limiter.take(("likes", "budget", ""), 1)
            with patch("app.routes.public.require") as check:
                for _ in range(29):
                    state.limiter.take(("likes", "budget", ""), 30)
                self.assertEqual(self.client.post("/api/posts/cloud/like").status_code, 429)
                check.assert_not_called()

    def test_asgi_size_limit_streaming_disconnect_and_cors(self):
        from fastapi import Request

        origin = "https://app.test"
        app = create_app(replace(self.settings, origins=(origin,)))

        @app.post("/api/test-stream")
        async def stream(request: Request):
            chunks = [len(chunk) async for chunk in request.stream() if chunk]
            return {"chunks": chunks}

        async def exercise(chunks, *, path="/api/guestbook", content_type=b"application/json",
                           headers=(), expected=413, consumed=None):
            scope = {
                "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
                "http_version": "1.1", "method": "POST", "scheme": "https",
                "path": path, "query_string": b"", "server": ("test", 443), "client": ("127.0.0.1", 1234),
                "headers": [(b"host", b"test"), (b"origin", origin.encode()), (b"content-type", content_type),
                            (b"authorization", self.admin["Authorization"].encode()), *headers],
            }
            messages = []
            n = 0

            async def receive():
                nonlocal n
                part = chunks[n]
                n += 1
                return ({"type": "http.disconnect"} if part is None else
                        {"type": "http.request", "body": part, "more_body": n < len(chunks)})

            async def send(message):
                messages.append(message)

            await app(scope, receive, send)
            starts = [m for m in messages if m["type"] == "http.response.start"]
            self.assertEqual(len(starts), 1)
            self.assertEqual(starts[0]["status"], expected)
            self.assertEqual(n, len(chunks) if consumed is None else consumed)
            headers_out = dict(starts[0]["headers"])
            self.assertEqual(headers_out[b"access-control-allow-origin"], origin.encode())
            self.assertEqual(headers_out[b"x-content-type-options"], b"nosniff")
            self.assertEqual(headers_out[b"cache-control"], b"no-store")
            return json.loads(b"".join(m["body"] for m in messages if m["type"] == "http.response.body"))

        async def verify():
            chunk = b" " * (1024**2)
            async with app.router.lifespan_context(app):
                await exercise([], headers=[(b"content-length", str(10 * 1024**2 + 1).encode())])
                await exercise([], headers=[(b"content-length", b"bad")])
                exact = await exercise([chunk] * 10, path="/api/test-stream", expected=200)
                self.assertEqual(exact["chunks"], [len(chunk)] * 10)
                await exercise([chunk] * 10 + [b"x"])
                await exercise([chunk] * 10 + [b"x", b"unread"], headers=[(b"transfer-encoding", b"chunked")],
                               consumed=11)
                await exercise([chunk] * 10 + [b"x"], headers=[(b"content-length", b"123")])
                await exercise([chunk] * 10 + [b"x"], path="/api/test-stream")
                header = (b'--bound\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\n'
                          b'Content-Type: image/png\r\n\r\n')
                await exercise([header] + [chunk] * 10, path="/api/studio/upload",
                               content_type=b"multipart/form-data; boundary=bound")
                await exercise([b"{", None], expected=400)
                await exercise([b'{"nickname":"A",', b'"content":"B"}'], expected=201)

        asyncio.run(verify())
        self.assertEqual(len(self.client.get("/api/guestbook").json()), 1)
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [])

    def test_memory_probe_threads_do_not_grow_pointer_cache(self):
        import ctypes
        import os

        def read(_):
            return metrics.memory_mb()

        if os.name == "nt":
            before = len(ctypes._pointer_type_cache)
        values = [read(i) for i in range(64)]
        with ThreadPoolExecutor(max_workers=8) as workers:
            values.extend(workers.map(read, range(256)))
        self.assertTrue(all(value is None or value > 0 for value in values))
        if os.name == "nt":
            self.assertEqual(len(ctypes._pointer_type_cache), before)
            with patch.object(metrics, "_GetProcessMemoryInfo", return_value=False):
                self.assertIsNone(metrics.memory_mb())
                self.assertEqual(self.client.get("/api/health").status_code, 200)
        else:
            with patch("pathlib.Path.read_text", side_effect=OSError):
                self.assertIsNone(metrics.memory_mb())

    def test_scrypt_concurrency_budget_busy_and_error_release(self):
        barrier = Barrier(3, timeout=5)
        release = Event()

        def wait_for_release(*_args, **_kwargs):
            barrier.wait()
            release.wait(timeout=5)
            return bytes(32)

        dummy = "scrypt$00$" + "00" * 32
        with TestClient(create_app(replace(self.settings, password=dummy))) as client:
            with patch("app.auth.hashlib.scrypt", side_effect=wait_for_release) as derive, \
                    ThreadPoolExecutor(max_workers=2) as workers:
                jobs = [workers.submit(verify_password, "fixture", dummy) for _ in range(2)]
                try:
                    barrier.wait()
                    result = client.post("/api/auth/login", json={"password": "fixture"})
                    self.assertEqual(result.status_code, 503)
                    self.assertGreater(int(result.headers["Retry-After"]), 0)
                    self.assertEqual(derive.call_count, 2)
                finally:
                    release.set()
                self.assertTrue(all(job.result() for job in jobs))
            with patch("app.auth.hashlib.scrypt", side_effect=[ValueError, ValueError, bytes(32)]):
                self.assertFalse(verify_password("fixture", dummy))
                self.assertFalse(verify_password("fixture", dummy))
                self.assertTrue(verify_password("fixture", dummy))

    def test_views_use_published_and_fixed_titles_and_reject_wrong_blog_paths(self):
        self.publish(title="正确标题")
        self.publish(slug="hidden", status="draft")
        url = "/api/metrics/view"

        def visit(kind, path, title="客户端文本"):
            resp = self.client.post(url, json={"kind": kind, "path": path, "title": title})
            self.assertEqual(resp.status_code, 200, resp.text)
            return resp.json()["counted"]

        self.assertFalse(visit("blog", "/blog/unknown/"))
        self.assertFalse(visit("blog", "/blog/read/?slug=hidden"))
        self.assertFalse(visit("blog", "/blog/cloud/"))
        self.assertTrue(visit("blog", "/blog/read/?slug=cloud"))
        self.assertTrue(visit("page", "/resume/"))
        with closing(connect(self.settings.db)) as conn:
            titles = [r[0] for r in conn.execute("SELECT title FROM page_views ORDER BY rowid")]
            self.assertEqual(titles, ["正确标题", "在线简历"])

    def test_metrics_require_static_source_or_actual_online_body(self):
        root = self.settings.db.parent / "articles"
        root.mkdir()
        (root / "tea.md").write_text(
            "---\ntitle: 静态茶记\npubDate: 2026-12-01\nsummary: 摘要\ncategory: 茶\n---\n正文", encoding="utf8")
        settings = replace(self.settings, sources=root)
        with TestClient(create_app(settings)) as client:
            def counted(path):
                return client.post("/api/metrics/view", json={
                    "kind": "blog", "path": path, "title": "客户端自报",
                }).json()["counted"]
            self.assertFalse(counted("/blog/read/?slug=tea"))
            self.assertTrue(counted("/blog/tea/"))
            self.assertEqual(import_posts(settings, root), (1, 0))
            self.assertTrue(counted("/blog/read/?slug=tea"))
            self.assertEqual(client.delete("/api/studio/posts/tea", headers=self.admin).status_code, 204)
            with patch("app.security.monotonic", return_value=10**12):
                self.assertFalse(counted("/blog/read/?slug=tea"))
                self.assertTrue(counted("/blog/tea/"))

    def test_work_title_from_default_dist_does_not_trust_first_visitor(self):
        root = self.settings.db.parent
        page = root / "dist/works/tea/index.html"
        page.parent.mkdir(parents=True)
        page.write_text("<title>纸 &amp; 笔 · 云隙 · KUMOMA</title>", encoding="utf8")
        with patch("app.static_posts.ROOT", root / "backend"), TestClient(create_app(self.settings)) as client:
            def visit(slug, title):
                return client.post("/api/metrics/view", json={
                    "kind": "work", "path": f"/works/{slug}/", "title": title,
                }).json()["counted"]
            self.assertFalse(visit("made-up", "不存在"))
            with patch("app.security.monotonic", return_value=10) as clock:
                self.assertTrue(visit("tea", "首位访客伪造"))
                clock.return_value += 601
                self.assertTrue(visit("tea", "另一客户端"))
                clock.return_value += 601
                with patch("app.metrics.today", return_value=metrics.today() + timedelta(days=1)):
                    self.assertTrue(visit("tea", "翌日"))
            top = client.get("/api/studio/stats", headers=self.admin).json()["top_works"]
            self.assertEqual(top, [{"path": "/works/tea/", "title": "纸 & 笔", "views": 3}])

    def test_work_metrics_validate_generated_paths_when_available(self):
        static = self.settings.db.parent / "dist"
        page = static / "works/云隙/index.html"
        page.parent.mkdir(parents=True)
        page.write_text("<h1>作品</h1>", encoding="utf-8")
        manifest = static / "static-posts.json"
        manifest.write_text("[]", encoding="utf-8")
        with TestClient(create_app(replace(self.settings, manifest=manifest))) as client:
            for slug, counted in [("missing", False), ("云隙", True)]:
                response = client.post("/api/metrics/view", json={
                    "kind": "work", "path": f"/works/{slug}/", "title": "作品",
                })
                self.assertEqual(response.status_code, 200)
                self.assertIs(response.json()["counted"], counted)
        with closing(connect(self.settings.db)) as db:
            rows = db.execute("SELECT path FROM page_views").fetchall()
            self.assertEqual([row["path"] for row in rows], ["/works/%E4%BA%91%E9%9A%99/"])

    def test_delete_storage_outside_write_lock_and_database_retry(self):
        asset, _ = self.upload_file(picture(), "png")
        url = "/api/studio/media/" + str(asset["id"])
        storage = self.client.app.state.media_storage
        real_delete = storage.delete
        params = {"expected_url": asset["url"]}

        def delete():
            return self.client.delete(url, headers=self.admin, params=params)

        def during_io(path):
            with closing(sqlite3.connect(self.settings.db, timeout=0.1)) as peer, peer:
                peer.execute("INSERT INTO site_settings VALUES ('sentinel', '{}', 'time')")
            real_delete(path)

        with patch.object(storage, "delete", side_effect=OSError("private")):
            failure = delete()
            self.assertEqual(failure.status_code, 502)
            self.assertNotIn("private", failure.text)
        self.assertEqual(self.client.get(asset["url"]).status_code, 200)
        with closing(connect(self.settings.db)) as db:
            db.executescript("""
                CREATE TRIGGER stop_delete BEFORE DELETE ON media_assets
                BEGIN SELECT RAISE(ABORT, 'simulated error'); END;
            """)
            with patch.object(storage, "delete", side_effect=during_io):
                self.assertEqual(delete().status_code, 503)
            self.assertEqual(db.execute("SELECT count(*) FROM media_assets").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT key FROM site_settings").fetchone()[0], "sentinel")
            self.assertEqual(self.client.get(asset["url"]).status_code, 404)
            db.execute("DROP TRIGGER stop_delete")
        self.assertEqual(delete().status_code, 204)
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [])

    def test_delete_rechecks_media_identity_after_storage_returns(self):
        asset, _ = self.upload_file(picture(), "png")
        second, _ = self.upload_file(picture(), "png")
        storage = self.client.app.state.media_storage
        real_delete = storage.delete

        def concurrent_replacement(url):
            real_delete(url)
            with closing(connect(self.settings.db)) as peer, peer:
                peer.execute("DELETE FROM media_assets WHERE id=?", (asset["id"],))
                peer.execute("UPDATE media_assets SET id=? WHERE id=?", (asset["id"], second["id"]))

        path = "/api/studio/media/" + str(asset["id"])
        with patch.object(storage, "delete", side_effect=concurrent_replacement) as operation:
            params = {"expected_url": asset["url"]}
            for _ in range(2):
                self.assertEqual(self.client.delete(path, headers=self.admin, params=params).status_code, 409)
            operation.assert_called_once_with(asset["url"])
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json()[0]["url"], second["url"])
        self.assertEqual(self.client.get(second["url"]).status_code, 200)

    def test_media_removed_during_or_before_delete_is_conflict_and_cos_503_pending(self):
        asset, _ = self.upload_file(picture(), "png")
        storage = self.client.app.state.media_storage
        path = "/api/studio/media/" + str(asset["id"])
        params = {"expected_url": asset["url"]}
        with patch.object(storage, "delete", side_effect=HTTPException(503, "COS 服务不可用")):
            self.assertEqual(self.client.delete(path, headers=self.admin, params=params).status_code, 502)
            self.assertIs(self.client.get("/api/studio/media", headers=self.admin).json()[0]["deleting"], True)

        def peer_removed(_url):
            with closing(connect(self.settings.db)) as db, db:
                db.execute("DELETE FROM media_assets WHERE id=?", (asset["id"],))

        with patch.object(storage, "delete", side_effect=peer_removed) as operation:
            for _ in range(2):
                self.assertEqual(self.client.delete(path, headers=self.admin, params=params).status_code, 409)
            operation.assert_called_once()
        self.assertEqual(self.client.delete(path, headers=self.admin).status_code, 404)

    def test_empty_ifd_webp_exif_metadata_removed(self):
        output = BytesIO()
        Image.new("RGB", (8, 8), "white").save(output, "WEBP", exif=Image.Exif().tobytes() + b"private-note")
        with Image.open(BytesIO(output.getvalue())) as image:
            self.assertFalse(image.getexif())
            self.assertTrue(image.info.get("exif"))
        _, stored = self.upload_file(output.getvalue(), "webp")
        self.assertNotIn(b"private-note", stored)
        with Image.open(BytesIO(stored)) as image:
            self.assertNotIn("exif", image.info)

    def test_cos_client_created_once_with_explicit_timeout(self):
        module = MagicMock()
        storage = CosMediaStorage(self.cos_settings())
        with patch.dict("sys.modules", {"qcloud_cos": module}), ThreadPoolExecutor(max_workers=8) as workers:
            clients = list(workers.map(lambda _: storage.client, range(32)))
        self.assertTrue(all(c is clients[0] for c in clients))
        module.CosConfig.assert_called_once()
        self.assertEqual(module.CosConfig.call_args.kwargs["Timeout"], 10)
        module.CosS3Client.assert_called_once()

    def test_static_webp_xmp_and_gif_comments_removed(self):
        for fmt, field in [("WEBP", "xmp"), ("GIF", "comment")]:
            with self.subTest(fmt=fmt):
                raw = BytesIO()
                Image.new("RGB", (8, 8), "white").save(raw, fmt, **{field: b"private-location"})
                self.assertIn(b"private-location", raw.getvalue())
                _, stored = self.upload_file(raw.getvalue(), fmt.lower())
                self.assertNotIn(b"private-location", stored)
                with Image.open(BytesIO(stored)) as cleaned:
                    self.assertNotIn(field, cleaned.info)

    def test_settings_whitespace_and_article_url_validation(self):
        with (patch.dict("os.environ", {}, clear=True),
              patch("app.config.dotenv_values", return_value={"KUMOMA_ENV": " PRODUCTION  "})):
            with self.assertRaises(RuntimeError):
                Settings.load()
        with (patch.dict("os.environ", {}, clear=True), patch("app.config.dotenv_values", return_value={
            "KUMOMA_ENV": None, "KUMOMA_ADMIN_PASSWORD": "test", "KUMOMA_JWT_SECRET": self.settings.secret,
        })):
            self.assertFalse(Settings.load().production)
        for invalid in ["https://:pass@host/", "https://@host", "https://host:", "http://host:0",
                        "https://host:65536", "https://host:text", "https://[::1]:"]:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                safe_url(invalid)
        for valid in ["/uploads/tea.png", "https://example.org:8443/a", "http://[::1]:8000/"]:
            self.assertEqual(safe_url(valid), valid)

    def test_boolean_series_order_is_not_a_number(self):
        endpoint = "/api/studio/posts"
        response = self.client.post(endpoint, json={**POST, "series_order": True}, headers=self.admin)
        self.assertEqual(response.status_code, 422, response.text)
        self.assertEqual(self.publish(series_order="42")["series_order"], 42)

    def test_yaml_ambiguous_text_survives_feed_and_import_without_exposing_drafts(self):
        directory = self.settings.db.parent / "blog"
        directory.mkdir()
        tags = ["ON", "OFF", "yes", "no", "true", "false", "007"]
        (directory / "tea.md").write_text(
            "---\ntitle: ON\npubDate: 2026-01-02\ntags: [" + ", ".join(tags)
            + "]\nsummary: false\ncategory: Yes\n---\n正文", encoding="utf8"
        )
        (directory / "draft.md").write_text("---\ndraft: yes\n---\n草稿", encoding="utf8")
        settings = replace(self.settings, sources=directory)
        with TestClient(create_app(settings)) as client:
            for online in (False, True):
                if online:
                    self.assertEqual(import_posts(settings, directory), (1, 0))
                    self.assertEqual(client.get("/api/posts/tea").json()["tags"], tags)
                items = ET.fromstring(client.get("/api/rss.xml").content).findall("channel/item")
                self.assertEqual(len(items), 1)
                self.assertEqual(items[0].findtext("title"), "ON")
                self.assertEqual(items[0].findtext("description"), "false")
                self.assertEqual([c.text for c in items[0].findall("category")], ["Yes", *tags])

    def test_16_bit_grayscale_png_keeps_midtones_in_webp(self):
        steps = [0, 4096, 8192, 16384, 32768, 49152, 57344, 65535]
        row = b"".join(value.to_bytes(2, "little") * 128 for value in steps)
        image = Image.frombytes("I;16", (1024, 128), row * 128)
        data = BytesIO()
        image.save(data, "PNG", compress_level=0)
        response = self.client.post("/api/studio/upload", headers=self.admin,
                                    files={"file": ("gray.png", data.getvalue(), "image/png")})
        self.assertEqual(response.status_code, 201, response.text)
        self.assertEqual(response.json()["mime_type"], "image/webp")
        with Image.open(BytesIO(self.client.get(response.json()["url"]).content)) as output:
            pixels = output.convert("L")
            for index, value in enumerate(steps):
                self.assertAlmostEqual(pixels.getpixel((128 * index + 64, 64)), value / 257, delta=3)

    def test_gray_png_exact_transparency_key_before_quantization(self):
        row = b"".join(value.to_bytes(2, "little") * 128 for value in [32768, 32769])
        image = Image.frombytes("I;16", (256, 64), row * 64)
        data = BytesIO()
        image.save(data, "PNG", transparency=32768, compress_level=0)
        response = self.client.post("/api/studio/upload", headers=self.admin,
                                    files={"file": ("alpha.png", data.getvalue(), "image/png")})
        self.assertEqual(response.status_code, 201, response.text)
        with Image.open(BytesIO(self.client.get(response.json()["url"]).content)) as output:
            self.assertEqual(output.mode, "RGBA")
            self.assertEqual(output.getpixel((64, 32))[3], 0)
            self.assertEqual(output.getpixel((192, 32))[3], 255)

    def test_empty_yaml_tags_do_not_break_feed_or_import(self):
        directory = self.settings.db.parent / "blog"
        directory.mkdir()
        (directory / "tea.md").write_text(
            "---\ntitle: 茶\npubDate: 2026-01-02\ntags:\nsummary: 光\ncategory: 手记\n---\n正文", encoding="utf8"
        )
        settings = replace(self.settings, sources=directory)
        with TestClient(create_app(settings)) as client:
            self.assertEqual(client.app.state.static_posts["tea"]["tags"], [])
            client.app.state.static_posts["tea"]["tags"] = None
            self.assertEqual(client.get("/api/rss.xml").status_code, 200)
            self.assertEqual(import_posts(settings, directory), (1, 0))
            self.assertEqual(client.get("/api/posts/tea").json()["tags"], [])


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


    async def test_webhook_connection_fallback_budget_and_no_resend(self):
        loop = asyncio.get_running_loop()
        records = [(0, 0, 0, "", (host, 443)) for host in ("1.1.1.1", "8.8.8.8")]
        url = "https://hooks.test/notify"
        writer, reader = MagicMock(), AsyncMock()
        writer.drain = AsyncMock()
        reader.readline.return_value = b"HTTP/1.1 204 OK\r\n"
        webhook.tls_context.cache_clear()
        self.addCleanup(webhook.tls_context.cache_clear)
        with (patch.object(loop, "getaddrinfo", return_value=records) as dns,
              patch("asyncio.open_connection") as connection, patch("ssl.create_default_context") as context):
            with self.assertRaises(ValueError):
                await webhook.send("https://hooks.test:", {})
            dns.assert_not_called()
            for failed in [OSError(), ssl.SSLError()]:
                connection.reset_mock()
                writer.reset_mock()
                connection.side_effect = [failed, (reader, writer)]
                await webhook.send(url, {})
                self.assertEqual([call.args[0] for call in connection.await_args_list], ["1.1.1.1", "8.8.8.8"])
                self.assertTrue(all(call.kwargs["server_hostname"] == "hooks.test"
                                    for call in connection.await_args_list))
                writer.write.assert_called_once()
                writer.close.assert_called_once()
            context.assert_called_once()
            for stage in ["write", "drain", "readline"]:
                connection.reset_mock()
                writer.reset_mock()
                connection.side_effect = [(reader, writer), (reader, writer)]
                failed = reader.readline if stage == "readline" else getattr(writer, stage)
                failed.side_effect = OSError("unknown result")
                with self.assertRaises(OSError):
                    await webhook.send(url, {})
                failed.side_effect = None
                self.assertEqual(connection.await_count, 1)
                writer.write.assert_called_once()
                writer.close.assert_called_once()

            # 不让线程池排队或首址的实际调度耗时决定能否尝试次址。
            with patch("asyncio.to_thread", return_value=context.return_value):
                connection.reset_mock()
                writer.reset_mock()
                connection.side_effect = [TimeoutError(), (reader, writer)]
                await webhook.send(url, {})
                self.assertEqual(connection.await_count, 2)
                self.assertEqual([call.args[0] for call in connection.await_args_list], ["1.1.1.1", "8.8.8.8"])
                writer.write.assert_called_once()
                writer.drain.assert_awaited_once()
                writer.close.assert_called_once()

                async def stalled(*args, **kwargs):
                    await asyncio.Event().wait()

                connection.reset_mock()
                writer.reset_mock()
                connection.side_effect = stalled
                with (patch.object(webhook, "TIMEOUT", 0.12),
                      patch("asyncio.timeout", wraps=asyncio.timeout) as budget,
                      self.assertLogs("app.webhook", "WARNING") as messages):
                    await asyncio.wait_for(webhook.deliver(url, {}), timeout=1)
                self.assertEqual(budget.call_args_list[0].args, (0.12,))
                self.assertIn("TimeoutError", messages.output[0])
                writer.write.assert_not_called()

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
