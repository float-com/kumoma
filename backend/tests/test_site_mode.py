"""双模式的来源选择与切换。源码、构建清单和数据库均在临时目录中生成。"""
from contextlib import closing
from dataclasses import replace
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from app import config, static_posts
from app.db import connect, initialize, insert_post, post_values, timestamp
from app.models import Post


class SiteMode(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory())).resolve()
        backend = root / "backend"
        backend.mkdir()
        self.enterContext(patch.object(config, "ROOT", backend))
        self.enterContext(patch.object(static_posts, "ROOT", backend))
        self.enterContext(patch.dict(os.environ, {
            "KUMOMA_ADMIN_PASSWORD": "test-only",
            "KUMOMA_JWT_SECRET": "isolated-test-only",
        }, clear=True))
        self.built = root / "dist/static-posts.json"
        self.source = root / "src/content/blog/example.md"
        self.source.parent.mkdir(parents=True)
        self.source.write_text("---\ntitle: 示例\npubDate: 2026-01-01\n---\n正文", encoding="utf-8")

    @staticmethod
    def manifest(path, slug):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps([
            {"slug": slug, "title": "清单文章", "date": "2026-01-02"},
            {"slug": "private-entry", "status": "private"},
        ]), encoding="utf-8")

    def test_default_and_explicit_demo_still_prefer_markdown(self):
        self.manifest(self.built, "from-build")
        for env in ({}, {"KUMOMA_MODE": "demo"}):
            with self.subTest(env=env), patch.dict(os.environ, env):
                settings = config.Settings.load()
                self.assertEqual(settings.mode, "demo")
                self.assertEqual(list(initialize(settings)), ["example"])

    def test_invalid_mode_rejected(self):
        for mode in ("", "preview", "Personal"):
            with self.subTest(mode=mode), patch.dict(os.environ, KUMOMA_MODE=mode):
                with self.assertRaisesRegex(ValueError, "KUMOMA_MODE"):
                    config.Settings.load()

    def test_personal_without_build_skips_markdown_and_syncs_empty_registry(self):
        os.environ["KUMOMA_MODE"] = "personal"
        settings = config.Settings.load()
        self.assertEqual(settings.mode, "personal")
        self.assertEqual(settings.sources, self.source.parent)
        with patch.object(static_posts, "documents", side_effect=AssertionError("不得读取示例 Markdown")):
            self.assertEqual(static_posts.registry(settings), [])
            self.assertEqual(initialize(settings), {})

    def test_personal_reads_build_and_explicit_manifest_wins(self):
        os.environ["KUMOMA_MODE"] = "personal"
        self.manifest(self.built, "from-build")
        self.assertEqual(list(initialize(config.Settings.load())), ["from-build"])
        os.environ["KUMOMA_STATIC_MANIFEST"] = "external.json"
        self.manifest(config.ROOT / "external.json", "external")
        self.assertEqual(list(initialize(config.Settings.load())), ["external"])
        (config.ROOT / "external.json").unlink()
        with self.assertRaises(FileNotFoundError):
            static_posts.registry(config.Settings.load())

    def test_production_checks_package_before_creating_database_or_uploads(self):
        site = "https://pilot.kumoma.test"
        self.built.parent.mkdir()
        self.built.write_text("[]", encoding="utf-8")
        meta = self.built.with_name("kumoma-mode.json")
        settings = replace(config.Settings.load(), production=True, mode="personal",
                           site_url=site + "/", manifest=self.built)
        for mode, origin in [(None, site), ("demo", site), ("personal", "https://wrong.test"),
                             ("personal", "https://example.com"), ("personal", "https://www.example.com"),
                             ("personal", "https://example.org"), ("personal", "https://blog.example.net"),
                             ("personal", "https://your-domain.example")]:
            with self.subTest(mode=mode, origin=origin):
                if mode:
                    meta.write_text(json.dumps({"mode": mode, "origin": origin}), encoding="utf-8")
                target = replace(settings, site_url=origin) if "example" in origin else settings
                with self.assertRaisesRegex(ValueError, "kumoma-mode|KUMOMA_MODE|KUMOMA_SITE_URL"):
                    initialize(target)
                self.assertFalse(settings.db.exists())
                self.assertFalse(settings.uploads.exists())

        meta.write_text(json.dumps({"mode": "personal", "origin": site}), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "KUMOMA_MODE"):
            initialize(replace(settings, mode="demo"))
        self.manifest(self.built, "from-demo")
        with self.assertRaisesRegex(ValueError, "static-posts"):
            initialize(settings)
        self.built.write_text("[]", encoding="utf-8")
        self.assertFalse(settings.db.exists())
        self.assertEqual(initialize(replace(settings, manifest=None)), {})

    def test_production_rejects_unexpected_detail_pages_without_changing_existing_data(self):
        settings = config.Settings.load()
        initialize(settings)
        origin = "https://pilot.kumoma.test"
        self.built.parent.mkdir()
        self.built.write_text("[]", encoding="utf-8")
        self.built.with_name("kumoma-mode.json").write_text(
            json.dumps({"mode": "personal", "origin": origin}), encoding="utf-8")
        production = replace(settings, production=True, mode="personal", site_url=origin, manifest=self.built)
        for path in ["works/old/index.html", "blog/old/index.html"]:
            page = self.built.parent / path
            page.parent.mkdir(parents=True)
            page.write_text("old")
            with self.subTest(path=path), self.assertRaisesRegex(ValueError, "静态详情"):
                initialize(production)
            page.unlink()
        with closing(connect(settings.db)) as db:
            self.assertEqual(db.execute("SELECT status FROM posts WHERE slug='example'").fetchone()[0], "published")

    def test_switch_withdraws_only_static_entries_and_demo_restores_them(self):
        settings = config.Settings.load()
        self.assertEqual(list(initialize(settings)), ["example"])
        now = timestamp()
        with closing(connect(settings.db)) as db, db:
            for status in ("published", "private", "draft"):
                post = Post(slug="online-" + status, title="在线稿", content_md="保留正文", status=status)
                insert_post(db, {
                    **post_values(post), "created_at": now, "updated_at": now,
                    "published_at": now if status == "published" else None,
                })
            online = "SELECT * FROM posts WHERE content_md IS NOT NULL ORDER BY id"
            original = db.execute(online).fetchall()
            self.assertEqual(len(original), 3)
            static = "SELECT id, status FROM posts WHERE slug='example' AND content_md IS NULL"
            original_id, status = db.execute(static).fetchone()
            self.assertEqual(status, "published")

        for mode, status in (("personal", "draft"), ("personal", "draft"), ("demo", "published")):
            with self.subTest(mode=mode), patch.dict(os.environ, KUMOMA_MODE=mode):
                initialize(config.Settings.load())
                with closing(connect(settings.db)) as db:
                    self.assertEqual(tuple(db.execute(static).fetchone()), (original_id, status))
                    self.assertEqual(db.execute(online).fetchall(), original)
