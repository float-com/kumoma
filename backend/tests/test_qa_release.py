"""封版回归。真实 FastAPI 路由、独立 SQLite 和临时文件。对象存储只用本地替身。"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from io import BytesIO
import json
from pathlib import Path
import secrets
from types import SimpleNamespace
from tempfile import TemporaryDirectory
from threading import Event
import unittest
from unittest.mock import Mock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image

from app.auth import token
from app.config import Settings
from app.db import connect, initialize
from app.media import CosMediaStorage, LocalMediaStorage, managed_media_url, post_media, safe_display_name
from app.security import ip_hash

with patch("app.config.dotenv_values", return_value={}):
    from app.main import create_app


WORK = {"name": "一号作品", "slug": "one", "kind": "game", "cover": "/images/one.webp"}
POST = {"slug": "demo", "title": "手记", "content_md": "正文", "status": "published"}
ASSET = {"id": "pic", "name": "配图", "category": "美术", "image": "/images/pic.png", "license": "仅展示"}


class ReleaseCase(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.settings = Settings(password="", secret=secrets.token_urlsafe(48),
                                 db=root / "test.db", uploads=root / "uploads")
        self.client = self.enterContext(TestClient(create_app(self.settings)))
        self.admin = {"Authorization": "Bearer " + token(self.settings.secret)["access_token"]}
        self.storage = self.client.app.state.media_storage

    def request(self, method, path, status=200, **kwargs):
        result = self.client.request(method, "/api/studio/" + path, headers=self.admin, **kwargs)
        self.assertEqual(result.status_code, status, result.text)
        if status != 204:
            return result.json()

    def save(self, path, data, status=None):
        new = path in ("posts", "notes")
        return self.request("POST" if new else "PUT", path, status or (201 if new else 200), json=data)

    def upload(self, name="茶色原图.png"):
        data = BytesIO()
        Image.new("RGB", (20, 15), "#af8c44").save(data, "PNG")
        return self.request("POST", "upload", 201, files={"file": (name, data.getvalue(), "image/png")})

    def delete(self, media, status=204, force=False):
        return self.request("DELETE", "media/" + str(media["id"]), status,
                            params={"expected_url": media["url"], "force": force})

    def assertUnavailable(self, path, payload):
        detail = self.save(path, payload, 409)["detail"]
        self.assertEqual(detail["code"], "MEDIA_UNAVAILABLE")
        self.assertIn("请重新上传或移除后再保存", detail["message"])


class MediaRelease(ReleaseCase):
    def test_original_url_blocks_delete_and_rejects_reintroduced_missing_media(self):
        media = self.upload()
        saved = dict(POST, original_url=media["url"] + "?v=2#pic_center", status="private")
        self.save("posts", saved)
        detail = self.delete(media, 409)["detail"]
        self.assertEqual(detail["code"], "MEDIA_IN_USE")
        self.assertEqual([p["slug"] for p in detail["posts"]], ["demo"])
        self.assertEqual(self.client.get(media["url"]).status_code, 200)
        self.save("posts/demo", dict(POST, original_url="https://other.example" + media["url"]))
        self.delete(media)
        self.assertUnavailable("posts/demo", saved)
        self.assertUnavailable("posts", dict(saved, slug="new-post"))

    def test_original_url_historical_broken_reference_can_be_retained_or_removed(self):
        media = self.upload()
        row = dict(POST, original_url=media["url"])
        self.save("posts", row)
        self.delete(media, force=True)
        self.save("posts/demo", dict(row, title="修正"))
        self.save("posts/demo", POST)
        self.assertUnavailable("posts/demo", row)

    def test_legacy_six_column_migration_is_lossless_and_idempotent(self):
        media = self.upload()
        with closing(connect(self.settings.db)) as db, db:
            db.execute("ALTER TABLE media_assets DROP COLUMN deleting")
        initialize(self.settings)
        initialize(self.settings)
        items = self.request("GET", "media")
        self.assertIs(items[0]["deleting"], False)
        self.assertEqual(items[0]["url"], media["url"])
        with closing(connect(self.settings.db)) as db:
            tables = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
            self.assertEqual({row[0] for row in tables}, {"posts", "notes", "guestbook", "post_comments",
                                                         "media_assets", "page_views", "site_settings", "post_likes"})

    def test_reference_variants_every_location_and_detach(self):
        for number, suffix in enumerate(("", "?v=2", "#pic_center", "?v=2#pic_center")):
            with self.subTest(suffix=suffix):
                media = self.upload()
                url = media["url"] + suffix
                slugs = [f"cover-{number}", f"body-{number}"]
                self.save("posts", dict(POST, slug=slugs[0], cover=url, status="draft"))
                self.save("posts", dict(POST, slug=slugs[1], content_md=f"![]({url})", status="private"))
                notes = [self.save("notes", {"content": "笔记", field: url})["id"] for field in ("image", "link")]
                self.save("resume", {"name": "示例", "experiences": [{"title": "演示", "demo_url": url}]})
                self.save("works", {"items": [dict(WORK, source_url=url)]})
                self.save("assets", {"items": [dict(ASSET, file=url)]})
                blocked = self.delete(media, 409)["detail"]
                self.assertEqual(blocked["code"], "MEDIA_IN_USE")
                self.assertEqual([x["slug"] for x in blocked["posts"]], slugs)
                self.assertEqual(blocked["notes"], notes)
                self.assertEqual(blocked["settings"], ["简历", "作品集", "素材库"])
                self.assertEqual(self.client.get(url).status_code, 200)
                for slug in slugs:
                    self.request("DELETE", f"posts/{slug}", 204)
                for note in notes:
                    self.request("DELETE", f"notes/{note}", 204)
                self.save("resume", {"reset": True})
                self.save("works", {"items": []})
                self.save("assets", {"items": []})
                self.delete(media)
                self.assertEqual(self.client.get(url).status_code, 404)

    def test_markdown_boundaries_local_and_cos_external_signatures(self):
        cos = CosMediaStorage(replace(self.settings, cos_cdn_base="https://cdn.invalid"), client=Mock())
        key = "202607/" + "b" * 32 + ".webp"
        local, remote = "/uploads/" + key, cos.base + key
        for url in (local, remote):
            self.assertEqual(managed_media_url(url + "?a=2#pic_center", cos), url)
            for end in ("", "\n", " ", ")", '"', "'", ">", "?a", "#b"):
                self.assertEqual(post_media(None, "(" + url + end, cos), {url})
        self.assertIsNone(managed_media_url(remote, self.storage))
        self.assertEqual(post_media(None, f'<img src="{remote}"> ![图]({local})', cos), {local, remote})
        self.assertEqual(post_media(None, f'<IMG SRC={remote}> <a href={local}>', cos), {local, remote})
        for value in ("/images/" + key, "/demos/" + key, "/files/" + key, "/uploads/fake.png",
                      "https://other.invalid" + local, "https://other.invalid/?x=" + remote,
                      "https://other.invalid/?signed=" + local, "https://other.invalid/?src=" + local,
                      "https://other.invalid/redirect?href=" + remote, remote + "extra", local + ".bak", local + "/other"):
            self.assertIsNone(managed_media_url(value, cos))
            self.assertFalse(post_media(value, f"![x]({value})", cos))
        cos.client.delete_object.assert_not_called()

    def test_no_match_on_similar_key_third_party_or_static(self):
        media = self.upload()
        url = media["url"]
        third = "https://other.invalid" + url + "?signature=abc"
        self.save("posts", dict(POST, cover=third, content_md=f"![图]({third}) <{url}.backup>"))
        self.save("notes", {"content": "演示", "link": "/demos/game/", "image": "/images/new.png"})
        self.save("resume", {"name": "测试", "pdf_url": "/files/cv.pdf"})
        self.delete(media)
        self.assertEqual(self.request("GET", "posts/demo")["cover"], third)

    def test_cos_dispatch_guard_and_timeout_retry(self):
        client = Mock()
        cos = CosMediaStorage(replace(self.settings, cos_cdn_base="https://cdn.invalid"), client)
        self.client.app.state.media_storage = cos
        media = self.upload()
        self.assertTrue(media["url"].startswith(cos.base))
        self.save("notes", {"content": "测试", "link": media["url"] + "?v=2"})
        self.assertEqual(self.delete(media, 409)["detail"]["notes"], [1])
        client.delete_object.assert_not_called()
        client.delete_object.side_effect = [TimeoutError("private"), {}]
        self.delete(media, 502, force=True)
        self.assertIs(self.request("GET", "media")[0]["deleting"], True)
        self.assertUnavailable("posts", dict(POST, content_md=f"![图]({media['url']}#pic_center)"))
        self.delete(media, force=True)
        self.assertEqual(client.delete_object.call_count, 2)
        self.assertEqual(self.request("GET", "media"), [])

    @staticmethod
    def submissions(url):
        return {
            "posts": dict(POST, cover=url),
            "posts/edit": dict(POST, slug="edit", content_md=f"![新插图]({url})"),
            "notes": {"content": "更新", "link": url},
            "resume": {"name": "作者", "awards": [{"title": "获奖", "certificate_image": url}]},
            "works": {"items": [dict(WORK, screenshots=[{"src": url}])]},
            "assets": {"items": [dict(ASSET, image=url)]},
        }

    def test_deletion_wins_all_five_content_types_and_edit_with_no_write_lock_during_io(self):
        self.save("posts", dict(POST, slug="edit"))
        delete = self.storage.delete
        for key in self.submissions(""):
            with self.subTest(path=key):
                media = self.upload()
                data = self.submissions(media["url"] + "?v=2#pic_center")[key]
                started, release = Event(), Event()

                def pause(url):
                    started.set()
                    self.assertTrue(release.wait(8))
                    delete(url)

                with patch.object(self.storage, "delete", side_effect=pause), ThreadPoolExecutor(1) as pool:
                    future = pool.submit(self.delete, media)
                    try:
                        self.assertTrue(started.wait(5))
                        self.assertIs(self.request("GET", "media")[0]["deleting"], True)
                        self.assertUnavailable(key, data)
                        self.assertEqual(self.client.get(media["url"]).status_code, 200)
                    finally:
                        release.set()
                    future.result(timeout=5)
                self.assertUnavailable(key, data)
                self.assertEqual(self.client.get(media["url"]).status_code, 404)
        self.assertEqual(self.request("GET", "posts/edit")["content_md"], POST["content_md"])
        self.assertEqual(len(self.request("GET", "posts")), 1)
        self.assertEqual(self.client.get("/api/notes").json(), [])
        for path in ("resume", "assets", "works"):
            self.assertFalse(self.client.get("/api/" + path).json()["configured"])

    def test_content_wins_all_five_types_and_edit(self):
        self.save("posts", dict(POST, slug="edit"))
        for key in self.submissions(""):
            with self.subTest(path=key):
                media = self.upload()
                self.save(key, self.submissions(media["url"] + "?v=2#pic_center")[key])
                self.assertEqual(self.delete(media, 409)["detail"]["code"], "MEDIA_IN_USE")
                self.assertEqual(self.client.get(media["url"]).status_code, 200)

    def test_rejection_before_io_and_unknown_result_do_not_lose_row(self):
        media = self.upload()
        with patch.object(self.storage, "delete", side_effect=HTTPException(400, "地址错误")):
            self.delete(media, 400)
        self.assertIs(self.request("GET", "media")[0]["deleting"], False)
        saved = dict(POST, cover=media["url"])
        self.save("posts", saved)
        real = self.storage.delete

        def lost_response(url):
            real(url)
            raise TimeoutError("private")

        with patch.object(self.storage, "delete", side_effect=lost_response):
            self.delete(media, 502, force=True)
        self.assertIs(self.request("GET", "media")[0]["deleting"], True)
        self.assertUnavailable("posts/demo", dict(saved, title="改字"))
        self.delete(media, force=True)
        self.save("posts/demo", dict(saved, title="允许改字"))
        self.assertUnavailable("posts", dict(saved, slug="new"))
        self.save("posts/demo", POST)
        self.assertUnavailable("posts/demo", saved)

    def test_original_display_name_is_admin_only_with_literal_paged_search(self):
        self.assertEqual(safe_display_name("C:\\private/草图\x00\u202e\n.png", "a"), "草图.png")
        self.assertEqual(safe_display_name("/folder/..", "随机名"), "随机名")
        self.assertEqual(len(safe_display_name("字" * 130, "x")), 120)
        rows = [self.upload("../本地/云图_A.png") for _ in range(2)]
        for number, media in enumerate(reversed(rows)):
            self.assertRegex(media["url"], r"^/uploads/[0-9]{6}/[0-9a-f]{32}\.webp$")
            self.assertNotIn("云图", json.dumps(media, ensure_ascii=False))
            self.assertNotIn("云图", str(self.client.get(media["url"]).headers))
            row, = self.request("GET", "media", params={"q": "云图_a", "limit": 1, "offset": number})
            self.assertEqual(row["filename"], "云图_A.png")
            self.assertEqual(row["url"], media["url"])
            self.assertEqual(self.request("GET", "media", params={"q": row["url"]}), [row])
        self.assertEqual(self.client.get("/api/studio/media").status_code, 401)
        with closing(connect(self.settings.db)) as db, db:
            db.execute("UPDATE media_assets SET filename='legacy.webp' WHERE id=?", (rows[0]["id"],))
        self.assertEqual(self.request("GET", "media", params={"q": "legacy.webp"})[0]["url"], rows[0]["url"])


class AuditRelease(ReleaseCase):
    def test_markdown_attribute_reference_and_save_have_the_same_boundaries(self):
        media = self.upload()
        url = media["url"]
        encoded = url.replace("/uploads/", "/%75ploads/").replace(".", "%2E")
        contents = [
            f"[图]:{url}", f"图（{url}）", f"<img src={url}/>", f"<a HREF={url}?v=2>",
            f'<video muted=""poster={encoded} />', f"图:{encoded}#pic_center",
        ]
        for i, body in enumerate(contents):
            self.save("posts", dict(POST, slug=f"case-{i}", content_md=body))
        blocked = self.delete(media, 409)["detail"]
        self.assertEqual(blocked["code"], "MEDIA_IN_USE")
        self.assertEqual(len(blocked["posts"]), len(contents))
        self.assertEqual(self.client.get(url).status_code, 200)
        self.delete(media, force=True)
        for body in contents:
            self.assertUnavailable("posts", dict(POST, content_md=body))

    def test_local_same_origin_absolute_and_normalized_object_paths(self):
        config = replace(self.settings, site_url="https://site.invalid/")
        self.client.app.state.media_storage = store = LocalMediaStorage(config.uploads, config.site_url)
        media = self.upload()
        url = media["url"]
        variant = "HTTPS://SITE.INVALID:443" + url.replace(".", "%2e") + "?file=a%20b#image"
        self.assertEqual(managed_media_url(variant, store), url)
        self.assertEqual(post_media(None, f'<img src="{variant}">', store), {url})
        self.save("posts", dict(POST, cover=variant))
        self.save("notes", {"content": "测试", "link": variant})
        self.save("assets", {"items": [dict(ASSET, image=variant)]})
        blocked = self.delete(media, 409)["detail"]
        self.assertEqual([len(blocked[x]) for x in ("posts", "notes", "settings")], [1, 1, 1])
        self.delete(media, force=True)
        self.assertUnavailable("notes", {"content": "测试", "link": variant})
        self.assertUnavailable("works", {"items": [dict(WORK, cover=variant)]})
        other = LocalMediaStorage(config.uploads, "http://site.invalid")
        self.assertEqual(managed_media_url("http://SITE.invalid:80" + url, other), url)
        for prefix in ("//", "http://", "https://user@", "https://x.invalid/?src=https://"):
            self.assertFalse(post_media(None, f"![x]({prefix}site.invalid{url})", store))
        for raw in ("https://site.invalid:8080" + url, "https://site.invalid.test" + url, "/%00" + url,
                    "/%2e%2e" + url, "/uploads/../.." + url, url.replace("/", "/%0a"),
                    url.replace("/uploads/", "/uploads%2F"), "https://[" + url):
            self.assertIsNone(managed_media_url(raw, store))

    def test_cos_default_port_and_hostname_case_protected_in_all_sources(self):
        cos = CosMediaStorage(replace(self.settings, cos_cdn_base="https://cdn.invalid"), client=Mock())
        self.client.app.state.media_storage = cos
        media = self.upload()
        url = media["url"].replace("https://cdn.invalid", "HTTPS://CDN.invalid:443")
        self.assertEqual(managed_media_url(url, cos), media["url"])
        self.save("posts", dict(POST, content_md=f"<video poster={url}/>"))
        self.save("notes", {"content": "COS", "image": url})
        self.save("resume", {"name": "测试", "awards": [{"title": "示例", "certificate_image": url}]})
        self.save("works", {"items": [dict(WORK, cover=url)]})
        self.save("assets", {"items": [dict(ASSET, image=url)]})
        blocked = self.delete(media, 409)["detail"]
        self.assertEqual([len(blocked[x]) for x in ("posts", "notes", "settings")], [1, 1, 3])
        cos.client.delete_object.assert_not_called()
        self.delete(media, force=True)
        self.assertUnavailable("posts", dict(POST, slug="new", content_md=f"[i]:{url}"))

    def test_force_cleanup_retry_needs_no_second_force_after_uncertain_io(self):
        media = self.upload()
        self.save("posts", dict(POST, cover=media["url"]))
        with patch.object(self.storage, "delete", side_effect=TimeoutError):
            self.delete(media, force=True, status=502)
        self.assertIs(self.request("GET", "media")[0]["deleting"], True)
        self.assertUnavailable("notes", {"content": "新笔记", "image": media["url"]})
        self.delete(media)
        self.assertEqual(self.request("GET", "media"), [])
        self.assertEqual(self.client.get(media["url"]).status_code, 404)

    def test_media_cursor_keeps_counts_and_old_offset_after_concurrent_changes(self):
        files = [self.upload(f"cloud-{i}.png") for i in range(6)]
        query = {"limit": 2, "q": "cloud"}
        first = self.request("GET", "media", params=query)
        self.assertEqual(first, self.request("GET", "media", params=dict(query, offset=0)))
        self.delete(files[-1])
        self.upload("else.png")
        second = self.client.get("/api/studio/media", headers=self.admin, params=dict(query, before_id=first[-1]["id"]))
        self.assertEqual(second.headers["x-total-count"], "5")
        self.assertEqual([row["id"] for row in second.json()], [files[3]["id"], files[2]["id"]])
        self.assertEqual(second.json(), self.request("GET", "media", params=dict(query, offset=1)))
        self.upload("cloud-new.png")
        rest = self.request("GET", "media", params={"before_id": files[2]["id"]})
        self.assertEqual([row["id"] for row in rest], [files[1]["id"], files[0]["id"]])

    def test_sqlite_int64_bounds_on_all_studio_ids_and_cursor(self):
        for invalid in (-1, 0, 2**63):
            for path in ("notes", "guestbook", "comments", "media"):
                self.request("DELETE", f"{path}/{invalid}", 422)
            self.request("PATCH", f"guestbook/{invalid}/pin", 422)
            self.request("GET", "media", 422, params={"before_id": invalid})
        self.request("DELETE", f"media/{2**63 - 1}", 404)

    def test_single_line_identity_but_multiline_public_message(self):
        self.save("posts", POST)
        for url in ("/api/guestbook", "/api/posts/demo/comments"):
            for raw in ("甲\n乙", "甲\r乙", "甲\u2028乙", "甲\n"):
                payload = {"nickname": raw, "content": "正文"}
                self.assertEqual(self.client.post(url, json=payload).status_code, 422)
            result = self.client.post(url, json={"nickname": "甲", "content": "第一行\n第二行"})
            self.assertEqual(result.status_code, 201)
        self.assertEqual(self.client.post("/api/guestbook", json={
            "nickname": "乙", "mood": "云\n间", "content": "正文",
        }).status_code, 422)

    def test_media_space_in_query_only_and_hidden_pin_requires_override(self):
        pdf = "/files/a.pdf?name=hello%20world"
        video = "https://cdn.invalid/demo.mp4?name=demo%20v1"
        self.assertEqual(self.save("resume", {"name": "作者", "pdf_url": pdf})["pdf_url"], pdf)
        self.save("resume", {"name": "作者", "pdf_url": "/files/a%20b.pdf"}, 422)
        self.save("resume", {"name": "作者", "pdf_url": "/files/a.pdf?x=%0A"}, 422)
        for field in ("featured_slug", "secondary_slug"):
            self.save("works", {"items": [], "hidden_static_slugs": ["one"], field: "one"}, 422)
        valid = self.save("works", {"items": [dict(WORK, video_url=video)], "hidden_static_slugs": ["one"],
                                    "featured_slug": "one"})
        self.assertEqual(valid["items"][0]["video_url"], video)
        self.assertEqual(valid["featured_slug"], "one")

    def test_ipv6_subnet_grouping_keeps_ipv4_distinct(self):
        def digest(host):
            return ip_hash(SimpleNamespace(client=SimpleNamespace(host=host), app=self.client.app))
        self.assertEqual(digest("2001:db8:0:1::1"), digest("2001:0db8:0:1:1234:5678:90ab:cdef"))
        self.assertNotEqual(digest("2001:db8::1"), digest("2001:db8:0:1::1"))
        self.assertNotEqual(digest("192.0.2.1"), digest("192.0.2.2"))
        self.assertEqual(digest("192.0.2.1"), digest("::ffff:192.0.2.1"))

    def test_site_origin_startup_validation_and_cors_exposed_headers(self):
        for origin in ("ftp://example.invalid", "https://a b", "http://a..b", "http://x:65536",
                       "https://a:b@x", "https://a.invalid?", "https://a.invalid/#a", "https://a.invalid/sub"):
            with self.assertRaisesRegex(ValueError, "KUMOMA_SITE_URL"):
                replace(self.settings, site_url=origin)
        for origin in ("http://[::1]:8000", "http://localhost:4321", "https://site.invalid/"):
            replace(self.settings, site_url=origin)
        site = "https://site.invalid"
        with TestClient(create_app(replace(self.settings, origins=(site,)))) as client:
            headers = client.get("/api/health", headers={"Origin": site}).headers
        self.assertEqual({h.strip().lower() for h in headers["access-control-expose-headers"].split(",")},
                         {"x-total-count", "content-disposition", "retry-after"})


class WorkRelease(ReleaseCase):
    def visit(self, slug):
        return self.client.post("/api/metrics/view", json={
            "path": "/works/view/?slug=" + slug, "title": "客户端标题", "kind": "work"
        }).json()["counted"]

    def top(self):
        return self.request("GET", "stats")["top_works"]

    def test_duplicate_slot_or_identity_rejected(self):
        for data in (
            {"items": [WORK], "featured_slug": "one", "secondary_slug": "one"},
            {"items": [dict(WORK, id="w_" + "f" * 16, slug=slug) for slug in ("one", "two")]},
            {"items": [dict(WORK, id="invalid")]},
        ):
            self.save("works", data, 422)
        self.assertFalse(self.client.get("/api/works").json()["configured"])

    def test_renamed_work_can_release_static_slug_to_the_other_slot_in_same_save(self):
        for pinned, other in (("featured_slug", "secondary_slug"), ("secondary_slug", "featured_slug")):
            with self.subTest(slot=pinned):
                original = self.save("works", {"items": [dict(WORK, slug="tea-ledger")], pinned: "tea-ledger"})
                changed = {"items": [dict(original["items"][0], slug="new-work")],
                           pinned: "new-work", other: "tea-ledger"}
                self.save("works", {**changed, "hidden_static_slugs": ["tea-ledger"]}, 422)
                saved = self.save("works", changed)
                self.assertEqual((saved[pinned], saved[other]), ("new-work", "tea-ledger"))

    def test_legacy_load_first_save_and_old_paths_remain_archived(self):
        raw = {"items": [WORK], "featured_slug": "one", "secondary_slug": "one"}
        with closing(connect(self.settings.db)) as db, db:
            db.execute("INSERT INTO site_settings VALUES('works',?,'2025-01-01')", (json.dumps(raw),))
            db.execute("INSERT INTO page_views(path,day,kind,title,views) VALUES(?,?,'work','旧路径',8)",
                       ("/works/view/?slug=one", "2025-02-02"))
        public = self.client.get("/api/works").json()
        item = public["items"][0]
        self.assertRegex(item["id"], "^w_[0-9a-f]{16}$")
        self.assertEqual(public["secondary_slug"], "")
        self.assertEqual(self.client.get("/api/works/one").json(), item)
        self.assertTrue(self.visit("one"))
        saved = self.save("works", {"items": [WORK]})
        self.assertEqual(saved["items"], [item])
        self.assertFalse(self.visit("one"))
        self.assertEqual(self.top()[0], {"archived": True, "views": 8, "path": None, "title": "旧路径"})
        self.assertEqual(self.top()[1]["views"], 1)
        with closing(connect(self.settings.db)) as db:
            record = db.execute("SELECT value_json FROM site_settings WHERE key='works'").fetchone()
            self.assertEqual(json.loads(record[0])["items"][0]["id"], item["id"])

    def test_cascade_revisions_order_dedup_and_stale_clients(self):
        old = self.save("works", {"items": [WORK, dict(WORK, slug="two")],
                                  "featured_slug": "one", "secondary_slug": "two"})
        before = {"name": "姓名", "experiences": [{"title": "作品", "project_slug": "one"}]}
        cv = self.save("resume", before)
        drafts = {}
        for slug in ("published", "draft", "private"):
            post = dict(POST, status=slug, slug=slug, related_projects=["one", "third", "uno", "two"])
            drafts[slug] = self.save("posts", post)["updated_at"]
        untouched = self.save("posts", POST)
        changes = [dict(w, slug=s) for w, s in zip(old["items"], ("uno", "dos"))]
        with patch("app.routes.studio.timestamp", return_value="2020-01-01T00:00:00.000+00:00"):
            saved = self.save("works", {"items": changes, "featured_slug": "one", "secondary_slug": "two",
                                       "expected_updated_at": old["updated_at"]})
        self.assertEqual((saved["featured_slug"], saved["secondary_slug"]), ("uno", "dos"))
        self.assertEqual(saved["synced"], {"resume": 1, "posts": 3})
        self.assertNotIn("synced", self.client.get("/api/works").json())
        resumed = self.client.get("/api/resume").json()
        self.assertEqual(resumed["experiences"][0]["project_slug"], "uno")
        self.assertGreater(resumed["updated_at"], cv["updated_at"])
        self.save("resume", dict(before, expected_updated_at=cv["updated_at"]), 409)
        for slug, stamp in drafts.items():
            current = self.request("GET", "posts/" + slug)
            self.assertGreater(current["updated_at"], stamp)
            self.assertEqual(current["related_projects"], ["uno", "third", "dos"])
            self.assertEqual(current["status"], slug)
            conflict = self.save("posts/" + slug, dict(POST, slug=slug, expected_updated_at=stamp), 409)
            self.assertEqual(conflict["detail"]["code"], "VERSION_CONFLICT")
        self.assertEqual(self.request("GET", "posts/demo"), untouched)
        self.assertEqual(self.client.get("/api/works/one").status_code, 404)
        self.assertEqual(self.client.get("/api/works/uno").json()["id"], old["items"][0]["id"])

    def test_cascade_is_atomic_and_maps_swapped_slugs_once(self):
        old = self.save("works", {"items": [WORK, dict(WORK, slug="two")],
                                   "featured_slug": "one", "secondary_slug": "two"})
        before = self.save("posts", dict(POST, related_projects=["one", "two"]))
        cv = self.save("resume", {"name": "姓名", "experiences": [{"title": "条目", "project_slug": "one"}]})
        swap = [dict(w, slug=s) for w, s in zip(old["items"], ("two", "one"))]
        stale = self.upload()
        self.delete(stale)
        self.assertUnavailable("works", {"items": [dict(swap[0], cover=stale["url"]), swap[1]]})
        self.assertEqual(self.client.get("/api/works").json(), old)
        self.assertEqual(self.client.get("/api/resume").json(), cv)
        self.assertEqual(self.request("GET", "posts/demo"), before)
        result = self.save("works", {"items": swap, "featured_slug": "one", "secondary_slug": "two"})
        # 两个显式推荐位均有在线作品接管，保持提交的标识；履历与手记按作品身份同步。
        self.assertEqual((result["featured_slug"], result["secondary_slug"]), ("one", "two"))
        self.assertEqual(self.request("GET", "posts/demo")["related_projects"], ["two", "one"])
        self.assertEqual(self.client.get("/api/resume").json()["experiences"][0]["project_slug"], "two")
        # 反向互换，模拟编辑器已跟随作品更新选项。
        undo = self.save("works", {"items": old["items"], "featured_slug": "one", "secondary_slug": "two"})
        self.assertEqual((undo["featured_slug"], undo["secondary_slug"]), ("one", "two"))

    def test_rename_identity_dedup_and_same_slug_reuse(self):
        old = self.save("works", {"items": [WORK]})["items"][0]
        self.assertTrue(self.visit("one"))
        self.save("works", {"items": [dict(old, slug="new", name="新标题")]})
        self.assertFalse(self.visit("one"))
        self.assertFalse(self.visit("new"))
        self.assertEqual(self.top(), [{"path": "/works/view/?slug=new", "title": "新标题", "views": 1}])
        self.save("works", {"items": []})
        self.save("works", {"items": [old]}, 409)
        self.assertTrue(self.top()[0]["archived"])
        item = self.save("works", {"items": [dict(WORK, slug="new", name="二号作品")]})["items"][0]
        self.assertNotEqual(item["id"], old["id"])
        self.assertEqual(len(self.top()), 1)
        self.assertTrue(self.visit("new"))
        self.assertFalse(self.visit("new"))
        self.assertEqual(sorted((row.get("archived", False), row["views"]) for row in self.top()),
                         [(False, 1), (True, 1)])
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(len(db.execute("PRAGMA table_info(page_views)").fetchall()), 5)
            self.assertEqual({r[0] for r in db.execute("SELECT path FROM page_views")},
                             {"work:" + old["id"], "work:" + item["id"]})

    def test_replacement_in_one_save_does_not_inherit_associations(self):
        old = self.save("works", {"items": [WORK], "featured_slug": "one"})["items"][0]
        self.save("posts", dict(POST, related_projects=["one", "other"]))
        self.save("resume", {"name": "姓名", "experiences": [{"title": "项目", "project_slug": "one"}]})
        current = self.save("works", {"items": [dict(WORK, id=None, name="全新作品")], "featured_slug": "one"})
        self.assertNotEqual(current["items"][0]["id"], old["id"])
        self.assertEqual(current["featured_slug"], "one")
        self.assertEqual(self.request("GET", "posts/demo")["related_projects"], ["other"])
        exp = self.client.get("/api/resume").json()["experiences"][0]
        self.assertEqual((exp["title"], exp["project_slug"]), ("项目", ""))
