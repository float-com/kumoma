"""读者身份、点赞幂等和免登录撤回。测试数据只写临时目录。"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from io import BytesIO
from pathlib import Path
import secrets
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient

from app.auth import token
from app.config import Settings
from app.db import connect, initialize

with patch("app.config.dotenv_values", return_value={}):
    from app.main import create_app


ARTICLE = "/api/posts/light"
LIKE = ARTICLE + "/like"
COMMENTS = ARTICLE + "/comments"
PAPERS = "/api/guestbook"
MESSAGE = {"nickname": "过客", "content": "见到第一片银杏叶"}
POST = {"title": "光", "slug": "light", "content_md": "正文", "status": "published"}


class ReaderUX(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.settings = Settings(password=secrets.token_urlsafe(), secret=secrets.token_urlsafe(36),
                                 db=root / "test.db", uploads=root / "files")
        self.client = self.enterContext(TestClient(create_app(self.settings)))
        self.admin = {"Authorization": "Bearer " + token(self.settings.secret)["access_token"]}
        self.assertEqual(self.client.post("/api/studio/posts", json=POST, headers=self.admin).status_code, 201)

    def test_upgrade_restart_preserves_existing_total_without_inventing_votes(self):
        with closing(connect(self.settings.db)) as db, db:
            db.execute("DROP TABLE IF EXISTS post_likes")
            db.execute("UPDATE posts SET likes=12 WHERE slug='light'")
        initialize(self.settings)
        self.assertFalse(self.client.get(ARTICLE).json()["liked"])
        self.assertEqual(self.client.delete(LIKE).json(), {"likes": 12, "liked": False})
        for _ in range(2):
            self.assertEqual(self.client.post(LIKE).json(), {"likes": 13, "liked": True})
        with TestClient(create_app(self.settings)) as restarted:
            self.assertTrue(restarted.get(ARTICLE).json()["liked"])
            for _ in range(2):
                self.assertEqual(restarted.delete(LIKE).json(), {"likes": 12, "liked": False})
        self.assertNotIn("liked", self.client.get("/api/posts").json()[0])

    def test_two_browsers_same_network_and_identity_clock(self):
        a, b = ({"X-Like-Visitor": secrets.token_hex(16)} for _ in range(2))
        self.assertEqual(self.client.post(LIKE, headers=a).json()["likes"], 1)
        self.assertFalse(self.client.get(ARTICLE, headers=b).json()["liked"])
        self.assertEqual(self.client.delete(LIKE, headers=b).json(), {"likes": 1, "liked": False})
        self.assertEqual(self.client.post(LIKE, headers=b).json()["likes"], 2)
        with closing(connect(self.settings.db)) as db, db:
            # 静态占位稿被认领或恢复时延续同一行及点赞归属。
            db.execute("UPDATE posts SET created_at='2025-01-01' WHERE slug='light'")
        self.assertTrue(self.client.get(ARTICLE, headers=a).json()["liked"])
        self.assertEqual(self.client.delete(LIKE, headers=a).json(), {"likes": 1, "liked": False})
        self.assertEqual(self.client.delete("/api/studio/posts/light", headers=self.admin).status_code, 204)
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM post_likes").fetchone()[0], 0)
        self.client.post("/api/studio/posts", json=POST, headers=self.admin)
        self.assertFalse(self.client.get(ARTICLE, headers=b).json()["liked"])
        self.assertEqual(self.client.delete(LIKE, headers=b).json()["likes"], 0)

    def test_concurrent_like_and_unlike_do_not_drift(self):
        with ThreadPoolExecutor(max_workers=6) as pool:
            for method, count in [("POST", 1), ("DELETE", 0)]:
                responses = list(pool.map(lambda _: self.client.request(method, LIKE), range(10)))
                self.assertEqual([r.json() for r in responses], [{"likes": count, "liked": bool(count)}] * 10)
                with closing(connect(self.settings.db)) as db:
                    self.assertEqual(db.execute("SELECT COUNT(*) FROM post_likes").fetchone()[0], count)

    def test_shared_rate_limit_and_private_visibility(self):
        self.client.put("/api/studio/posts/light", headers=self.admin, json={**POST, "status": "private"})
        self.assertEqual(self.client.delete(LIKE).status_code, 404)
        self.assertEqual(self.client.post(LIKE).status_code, 404)
        self.assertEqual(self.client.get(ARTICLE).status_code, 404)
        for _ in range(28):
            self.assertEqual(self.client.delete(LIKE, headers={"X-Like-Visitor": secrets.token_hex(16)}).status_code, 404)
        self.assertEqual(self.client.post(LIKE).status_code, 429)

    def create(self, path):
        result = self.client.post(path, json=MESSAGE)
        self.assertEqual(result.status_code, 201)
        entry = result.json()
        self.assertNotIn("ip_hash", entry)
        self.assertIn("delete_token", entry)
        self.assertEqual(result.headers["cache-control"], "no-store")
        return path + "/" + str(entry["id"]), {"X-Delete-Token": entry["delete_token"]}

    def test_only_creator_gets_withdrawal_receipt_never_lists_or_webhook(self):
        for path in (COMMENTS, PAPERS):
            with patch("app.routes.public.schedule") as webhook:
                target, receipt = self.create(path)
            self.assertNotIn("delete_token", webhook.call_args.args[2])
            for listing in [path, "/api/studio/comments" if path == COMMENTS else PAPERS]:
                records = self.client.get(listing, headers=self.admin).json()
                self.assertTrue(records)
                for row in records:
                    self.assertFalse({"delete_token", "ip_hash"}.intersection(row))
            self.assertEqual(self.client.delete(target, headers=receipt).status_code, 204)
            self.assertEqual(self.client.delete(target, headers=receipt).status_code, 404)
            self.assertFalse(self.client.get(path).json())

    def test_receipts_scoped_to_type_row_version_and_current_article(self):
        first, a = self.create(COMMENTS)
        second, b = self.create(COMMENTS)
        paper, p = self.create(PAPERS)
        for url, bad in [(first, {}), (first, b), (second, a), (first, p), (paper, a),
                         (paper, {"X-Delete-Token": "forged"}), (first, {"Authorization": "Bearer expired"})]:
            self.assertEqual(self.client.delete(url, headers=bad).status_code, 403)
        self.assertEqual(self.client.delete(first.replace("light", "other"), headers=a).status_code, 404)
        with closing(connect(self.settings.db)) as db, db:
            db.execute("UPDATE guestbook SET created_at='2020-01-01' WHERE id=1")
        self.assertEqual(self.client.delete(paper, headers=p).status_code, 403)
        self.assertEqual(self.client.delete(first, headers={**a, "Authorization": "Bearer old"}).status_code, 204)
        self.assertEqual(self.client.delete(second, headers=b).status_code, 204)
        self.assertEqual(len(self.client.get(PAPERS).json()), 1)

    def test_admin_can_delete_other_public_entries_with_valid_jwt_only(self):
        invalid = {"Authorization": "Bearer " + token(secrets.token_urlsafe(32))["access_token"]}
        for path in (COMMENTS, PAPERS):
            target, _ = self.create(path)
            self.assertEqual(self.client.delete(target, headers=invalid).status_code, 403)
            self.assertEqual(self.client.delete(target, headers={**self.admin, "X-Delete-Token": "stale"}).status_code, 204)
            self.assertEqual(self.client.delete(target, headers=self.admin).status_code, 404)
            self.assertEqual(self.client.delete(path + "/9223372036854775808", headers=self.admin).status_code, 422)

    def test_rename_backup_and_restore_preserve_likes_and_withdrawal(self):
        visitor = {"X-Like-Visitor": secrets.token_hex(16)}
        self.assertTrue(self.client.post(LIKE, headers=visitor).json()["liked"])
        target, receipt = self.create(COMMENTS)
        paper, paper_receipt = self.create(PAPERS)
        post = self.client.get(ARTICLE).json()
        update = {**POST, "slug": "evening", "expected_updated_at": post["updated_at"]}
        renamed = self.client.put("/api/studio/posts/light", json=update, headers=self.admin)
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual(self.client.delete(target, headers=receipt).status_code, 404)
        response = self.client.get("/api/studio/backup.zip", headers=self.admin)
        self.assertEqual(response.status_code, 200)
        snapshot = self.settings.db.with_name("restored.db")
        with ZipFile(BytesIO(response.content)) as archive:
            snapshot.write_bytes(archive.read("kumoma.db"))
        with TestClient(create_app(replace(self.settings, db=snapshot))) as restored:
            path = "/api/posts/evening"
            self.assertTrue(restored.get(path, headers=visitor).json()["liked"])
            self.assertEqual(restored.delete(path + "/like", headers=visitor).json()["likes"], 0)
            self.assertEqual(restored.delete(target.replace("light", "evening"), headers=receipt).status_code, 204)
            self.assertEqual(restored.delete(paper, headers=paper_receipt).status_code, 204)
        # 对恢复副本的操作不应影响原始数据库。
        self.assertEqual(self.client.get("/api/posts/evening", headers=visitor).json()["likes"], 1)
        self.assertEqual(len(self.client.get(PAPERS).json()), 1)

    def test_cors_allows_reader_headers_only_for_configured_origins(self):
        origin = "http://localhost:4321"
        with TestClient(create_app(replace(self.settings, origins=(origin,)))) as client:
            for path, header in [(LIKE, "X-Like-Visitor"), (PAPERS + "/1", "X-Delete-Token")]:
                headers = {"Origin": origin, "Access-Control-Request-Method": "DELETE",
                           "Access-Control-Request-Headers": header}
                result = client.options(path, headers=headers)
                self.assertEqual(result.status_code, 200)
                self.assertEqual(result.headers["access-control-allow-origin"], origin)
                self.assertIn(header.lower(), result.headers["access-control-allow-headers"].lower())
                rejected = client.options(path, headers={**headers, "Origin": "https://other.invalid"})
                self.assertNotIn("access-control-allow-origin", rejected.headers)
