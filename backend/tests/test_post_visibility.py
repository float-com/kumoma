"""三态文章、多专栏、备份与管理图床。每个用例使用独立的临时 SQLite 数据库。"""
from contextlib import closing
from dataclasses import replace
from io import BytesIO
import json
from pathlib import Path
import secrets
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from fastapi.testclient import TestClient
import yaml

from app.auth import token
from app.config import Settings
from app.db import connect, initialize, insert_post, post_values
from app.main import create_app
from app.models import Post
from scripts.import_static_posts import import_posts


# 914ace9 的建表脚本与启动后建立的部分索引，独立于新版本的 SCHEMA。
LEGACY = """
CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL,
    summary TEXT NOT NULL, content_md TEXT, category TEXT NOT NULL, tags_json TEXT NOT NULL,
    style_preset TEXT NOT NULL CHECK(style_preset IN ('paper','night','hud','journal')),
    cover TEXT, series TEXT, series_order INTEGER, related_projects_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('draft','published')),
    migrated_from TEXT, original_url TEXT, likes INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, published_at TEXT,
    word_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, tag TEXT NOT NULL, mood TEXT NOT NULL, content TEXT NOT NULL,
    image TEXT, link TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS guestbook (
    id INTEGER PRIMARY KEY AUTOINCREMENT, nickname TEXT NOT NULL, mood TEXT NOT NULL,
    paper_style TEXT NOT NULL CHECK(paper_style IN ('amber','sage','cream')),
    content TEXT NOT NULL, ip_hash TEXT NOT NULL, is_pinned INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS post_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, post_slug TEXT NOT NULL REFERENCES posts(slug)
        ON UPDATE CASCADE ON DELETE CASCADE,
    nickname TEXT NOT NULL, content TEXT NOT NULL, ip_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT, filename TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL, size_bytes INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS page_views (
    path TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('blog','work','page')),
    title TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (path, day)
);
CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS views_by_day ON page_views(day);
CREATE INDEX IF NOT EXISTS published ON posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS conversation ON post_comments(post_slug, id DESC);
CREATE INDEX IF NOT EXISTS pinned ON guestbook(is_pinned DESC, id DESC);
CREATE INDEX published_online ON posts(COALESCE(published_at,created_at) DESC, id DESC)
    WHERE status='published' AND content_md IS NOT NULL;
"""

POST = {"slug": "tea", "title": "茶记", "content_md": "正文", "status": "published"}
WHEN = "2021-05-02T16:15:14.000+00:00"


class Isolated(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.settings = Settings(password="", secret=secrets.token_urlsafe(48),
                                 db=self.root / "test.db", uploads=self.root / "uploads")


class LegacyMigration(Isolated):
    def setUp(self):
        super().setUp()
        with closing(connect(self.settings.db)) as db, db:
            db.executescript(LEGACY)
            db.executemany("""
                INSERT INTO posts(id,slug,title,summary,category,tags_json,content_md,style_preset,
                    related_projects_json,status,likes,created_at,updated_at,published_at,word_count)
                VALUES(?,?,'标题','摘要',?,'["笔记"]',?,'paper','[]',?,38,'2019-01-01','2026-01-02',?,?)
            """, [(8, "tea", '旧"类', "原稿", "published", WHEN, 83),
                  (13, "later", "未分类", "保密", "draft", None, 42),
                  (22, "file", "", None, "published", WHEN, 0)])
            for slug in ("tea", "file"):
                db.execute("INSERT INTO post_comments VALUES(NULL,?,'云','留言','hash',?)", (slug, WHEN))
            self.rows = [dict(r) for r in db.execute("SELECT * FROM posts ORDER BY id")]
            self.comments = db.execute("SELECT * FROM post_comments ORDER BY id").fetchall()

    def test_914ace9_upgrade_preserves_rows_comments_indexes_and_allows_private(self):
        initialize(self.settings)
        initialize(self.settings)
        with closing(connect(self.settings.db)) as db, db:
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])
            self.assertEqual(db.execute("SELECT * FROM post_comments ORDER BY id").fetchall(), self.comments)
            rows = db.execute("SELECT * FROM posts ORDER BY id").fetchall()
            self.assertEqual([{k: r[k] for k in self.rows[0]} for r in rows], self.rows)
            self.assertEqual([json.loads(r["columns_json"]) for r in rows], [['旧"类'], [], []])
            indexes = {r["name"]: r for r in db.execute("PRAGMA index_list(posts)")}
            self.assertTrue({"published", "published_online", "posts_source_identity"} <= indexes.keys())
            identity = indexes["posts_source_identity"]
            self.assertEqual((identity["unique"], identity["partial"]), (1, 1))
            db.execute("""UPDATE posts SET slug='renamed',status='private',columns_json='["甲","乙"]',
                       source_platform='csdn',source_id='1' WHERE id=8""")
            self.assertEqual(db.execute("SELECT post_slug FROM post_comments WHERE id=1").fetchone()[0], "renamed")
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("UPDATE posts SET source_platform='csdn',source_id='1' WHERE id=13")
            self.assertEqual(db.execute("PRAGMA foreign_key_check").fetchall(), [])

    def test_invalid_foreign_key_rolls_back_schema_and_data(self):
        with closing(connect(self.settings.db)) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            db.execute("UPDATE post_comments SET post_slug='missing' WHERE id=1")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "外键"):
            initialize(self.settings)
        with closing(connect(self.settings.db)) as db:
            self.assertEqual([dict(r) for r in db.execute("SELECT * FROM posts ORDER BY id")], self.rows)
            self.assertFalse(db.execute("SELECT 1 FROM sqlite_master WHERE name='posts_v2'").fetchone())
            self.assertEqual(len(db.execute("PRAGMA foreign_key_check").fetchall()), 1)


class ArticleAPI(Isolated):
    def setUp(self):
        super().setUp()
        self.admin = {"Authorization": "Bearer " + token(self.settings.secret)["access_token"]}
        self.client = self.enterContext(TestClient(create_app(self.settings)))

    def write(self, edit=False, **fields):
        endpoint = "/api/studio/posts" + ("/tea" if edit else "")
        response = self.client.request("PUT" if edit else "POST", endpoint, headers=self.admin,
                                       json={**POST, **fields})
        self.assertEqual(response.status_code, 200 if edit else 201, response.text)
        return response.json()

    def test_columns_source_identity_and_search(self):
        source = {"source_platform": "csdn", "source_id": "009.Ac-b_d"}
        post = self.write(columns=[" Java ", "程序设计", "Java"], category="旧分类", **source)
        self.assertEqual((post["columns"], post["category"]), (["Java", "程序设计"], "Java"))
        for query in ({"category": "Java"}, {"category": "程序设计"}, {"q": "程序设计"}):
            result = self.client.get("/api/posts", params=query).json()
            self.assertEqual(len(result), 1)
            self.assertEqual(result[0]["columns"], post["columns"])
            self.assertEqual(result[0]["source_id"], source["source_id"])
        self.assertEqual(self.client.get("/api/posts", params={"category": "旧分类"}).json(), [])
        saved = self.write(edit=True, category="", columns=["程序设计", "Java"])
        self.assertEqual(saved["category"], "程序设计")
        self.assertEqual([saved[k] for k in source], list(source.values()))
        duplicate = self.client.post("/api/studio/posts", headers=self.admin,
                                     json={**POST, **source, "slug": "other"})
        self.assertEqual(duplicate.status_code, 409)
        self.write(slug="other", source_id=source["source_id"], source_platform="local")
        self.assertEqual(self.write(slug="one", category="归档")["columns"], ["归档"])
        self.assertEqual(self.write(slug="none", columns=[], category="未分类")["columns"], [])
        for fields in ({"columns": [""]}, {"columns": ["字" * 33]},
                       {"columns": [str(i) for i in range(9)]}, {"source_id": "1/2"},
                       {"source_id": "1 "}, {"source_id": ""}, {"source_id": "x" * 81},
                       {"source_platform": "x" * 33}):
            response = self.client.post("/api/studio/posts", headers=self.admin, json={**POST, **fields})
            self.assertEqual(response.status_code, 422, fields)

    def test_private_absent_from_every_public_route_and_preview_views(self):
        hidden = self.write(status="private", title="私密日记", columns=["日记", "秘密"])
        self.assertIsNone(hidden["published_at"])
        public = "/api/posts/tea"
        url = "/api/studio/posts/tea"
        self.assertEqual(self.client.get(url).status_code, 401)
        self.assertEqual(self.client.get(url, headers=self.admin).json(), hidden)
        item = self.client.get("/api/studio/posts", headers=self.admin).json()[0]
        self.assertEqual((item["status"], item["columns"], item["published_at"]),
                         ("private", hidden["columns"], None))
        for method, suffix in (("GET", ""), ("GET", "/comments"), ("POST", "/like"), ("POST", "/comments")):
            response = self.client.request(method, public + suffix, json={"nickname": "读者", "content": "评论"})
            self.assertEqual(response.status_code, 404)
        self.assertEqual(self.client.get(public, headers=self.admin).status_code, 404)
        self.assertEqual(self.client.get("/api/posts").json(), [])
        self.assertEqual(self.client.get("/api/posts", params={"q": "秘密"}).json(), [])
        self.assertEqual(self.client.get("/api/health").json()["postCount"], 0)
        self.assertEqual(ET.fromstring(self.client.get("/api/rss.xml").content).findall("channel/item"), [])
        view = {"kind": "blog", "path": "/blog/read/?slug=tea", "title": hidden["title"]}
        self.assertFalse(self.client.post("/api/metrics/view", headers=self.admin, json=view).json()["counted"])
        self.assertEqual(self.client.get("/api/studio/stats", headers=self.admin).json()["total_views"], 0)
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM page_views").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM post_comments").fetchone()[0], 0)

    def test_private_first_publication_republish_and_archived_statistics(self):
        initial = self.write(status="private")
        published = self.write(edit=True)
        self.assertGreater(published["published_at"], initial["created_at"])
        view = {"kind": "blog", "path": "/blog/read/?slug=tea", "title": "随意填写"}
        self.assertTrue(self.client.post("/api/metrics/view", json=view).json()["counted"])
        for state in ("private", "draft"):
            hidden = self.write(edit=True, status=state, title="绝密新标题")
            self.assertEqual(hidden["published_at"], published["published_at"])
            ranking = self.client.get("/api/studio/stats", headers=self.admin).json()["top_posts"]
            self.assertEqual(ranking, [{"path": None, "title": POST["title"], "views": 1, "archived": True}])
            self.assertEqual(self.client.get("/api/posts/tea").status_code, 404)
            self.assertNotIn("绝密新标题", self.client.get("/api/rss.xml").text)
            self.assertEqual(self.write(edit=True)["published_at"], published["published_at"])

    def test_preview_can_disable_metrics_even_for_public_pages(self):
        with TestClient(create_app(replace(self.settings, metrics_enabled=False))) as client:
            result = client.post("/api/metrics/view", json={"kind": "page", "path": "/", "title": "首页"})
            self.assertEqual(result.json(), {"counted": False})
            self.assertEqual(client.get("/api/studio/stats", headers=self.admin).json()["total_views"], 0)

    def test_static_and_private_conflicts_and_hidden_markdown(self):
        self.write(status="private")
        folder = self.root / "source"
        folder.mkdir()
        for i, marker in enumerate(("status: private", "status: draft", "draft: true", "status: private\ndraft: false")):
            (folder / f"hidden-{i}.md").write_text(f"---\n{marker}\n---\n隐藏", encoding="utf8")
        settings = replace(self.settings, sources=folder)
        self.assertEqual(initialize(settings), {})
        self.assertEqual(import_posts(settings, folder), (0, 0))
        manifest = self.root / "static-posts.json"
        manifest.write_text(json.dumps([{"slug": "tea", "status": "private"}]), encoding="utf8")
        self.assertEqual(initialize(replace(self.settings, manifest=manifest)), {})
        (folder / "tea.md").write_text("---\ntitle: 公开\npubDate: 2022-01-01\n---\n公开", encoding="utf8")
        with self.assertRaisesRegex(ValueError, "私密"):
            initialize(settings)
        self.write(edit=True)
        with TestClient(create_app(settings)) as client:
            result = client.put("/api/studio/posts/tea", headers=self.admin, json={**POST, "status": "private"})
            self.assertEqual(result.status_code, 409)
            self.assertEqual(client.get("/api/posts/tea").json()["status"], "published")

    def test_rss_limit_50_publication_order_and_unique_categories(self):
        with closing(connect(self.settings.db)) as db, db:
            for i in range(163):
                data = post_values(Post(**{**POST, "slug": f"item-{i}", "title": str(i)},
                                        columns=["开发", "笔记"], tags=["笔记", "Java", "开发"]))
                data.update(created_at=WHEN, updated_at=WHEN,
                            published_at="2024-01-01T00:00:00.000+00:00" if i == 1 else WHEN)
                insert_post(db, data, imported=True)
        self.write(status="private")
        self.write(slug="draft", status="draft")
        items = ET.fromstring(self.client.get("/api/rss.xml").content).findall("channel/item")
        self.assertEqual([int(p.findtext("title")) for p in items], [1, *range(162, 113, -1)])
        self.assertEqual([e.text for e in items[0].findall("category")], ["开发", "笔记", "Java"])

    def test_backup_reimport_retains_historical_first_date_and_skips_private(self):
        created = "2018-01-01T00:00:00.000+00:00"
        data = {"source_platform": "csdn", "source_id": "007", "columns": ["专题", "ON"]}
        with patch("app.routes.studio.timestamp", return_value=created):
            self.write(status="draft", **data)
        with patch("app.routes.studio.timestamp", return_value=WHEN):
            self.write(edit=True, **data)
        self.write(slug="hidden", status="private")
        archive = self.client.get("/api/studio/backup.zip", headers=self.admin)
        output = self.root / "backup"
        output.mkdir()
        with ZipFile(BytesIO(archive.content)) as backup:
            for slug in ("tea", "hidden"):
                raw = backup.read("posts/" + slug + ".md")
                (output / (slug + ".md")).write_bytes(raw)
                meta = yaml.safe_load(raw.decode()[4:].split("\n---\n")[0])
                self.assertEqual(meta["draft"], slug == "hidden")
                if slug == "tea":
                    self.assertEqual((meta["createdAt"], meta["pubDate"]), (created, WHEN))
                    self.assertEqual(meta["sourceId"], "007")
                    self.assertEqual(meta["columns"], data["columns"])
                else:
                    self.assertEqual(meta["status"], "private")
        settings = replace(self.settings, db=self.root / "restored.db")
        self.assertEqual(import_posts(settings, output), (1, 0))
        with TestClient(create_app(settings)) as client:
            restored = client.get("/api/posts/tea").json()
            self.assertEqual((restored["created_at"], restored["published_at"]), (created, WHEN))
            self.assertEqual({k: restored[k] for k in data}, data)
            self.assertEqual(client.get("/api/posts/hidden").status_code, 404)

    def test_media_pagination_2100_images_and_literal_search(self):
        with closing(connect(self.settings.db)) as db, db:
            db.executemany("""
                INSERT INTO media_assets(filename,url,mime_type,size_bytes,created_at)
                VALUES(?,?,'image/png',40,?)
            """, ((f"img-{i:04d}.png", f"/uploads/set{i%3}/{i}.png", WHEN) for i in range(2100)))
        url = "/api/studio/media"
        page = self.client.get(url, headers=self.admin, params={"offset": 24, "limit": 24})
        self.assertEqual(page.headers["x-total-count"], "2100")
        self.assertEqual([r["id"] for r in page.json()], list(range(2076, 2052, -1)))
        for q, total in (("IMG-020", 10), ("SET1/", 700), ("%", 0), ("_", 0), ("", 2100)):
            result = self.client.get(url, headers=self.admin, params={"q": q})
            self.assertEqual(result.headers["x-total-count"], str(total))
            self.assertEqual(len(result.json()), total)
        for params in ({"offset": -1}, {"limit": 0}, {"limit": 201}):
            self.assertEqual(self.client.get(url, headers=self.admin, params=params).status_code, 422)

    def test_media_shared_reference_prevents_delete_until_explicit_force(self):
        url = "/uploads/202504/" + "a" * 32 + ".png"
        with closing(connect(self.settings.db)) as db, db:
            db.execute("INSERT INTO media_assets(id,filename,url,mime_type,size_bytes,created_at) "
                       "VALUES(1,'test.png',?,'image/png',40,?)", (url, WHEN))
        self.write(cover=url, content_md=f"![]({url})")
        self.write(slug="other", title="第二篇", status="private", content_md=f"![]({url}#pic_center)")
        self.write(slug="draft", status="draft", cover=url)
        self.client.post("/api/studio/notes", headers=self.admin, json={"content": "图片", "image": url})
        endpoint = "/api/studio/media/1"
        with patch.object(self.client.app.state.media_storage, "delete") as delete:
            blocked = self.client.delete(endpoint, headers=self.admin, params={"expected_url": url})
            self.assertEqual(blocked.status_code, 409)
            detail = blocked.json()["detail"]
            self.assertEqual(detail["code"], "MEDIA_IN_USE")
            self.assertEqual(detail["posts"], [
                {"slug": "tea", "title": "茶记", "status": "published"},
                {"slug": "other", "title": "第二篇", "status": "private"},
                {"slug": "draft", "title": "茶记", "status": "draft"},
            ])
            self.assertEqual(detail["notes"], [1])
            stale = self.client.delete(endpoint, headers=self.admin, params={"expected_url": "old", "force": True})
            self.assertEqual(stale.status_code, 409)
            delete.assert_not_called()
            self.assertEqual(len(self.client.get("/api/studio/media", headers=self.admin).json()), 1)
            result = self.client.delete(endpoint, headers=self.admin, params={"expected_url": url, "force": True})
            self.assertEqual(result.status_code, 204)
            delete.assert_called_once_with(url)
        self.assertEqual(self.client.get("/api/studio/media", headers=self.admin).json(), [])
