"""看板与专栏的接口回归。沿用封版测试的隔离配置、图床及真实鉴权。"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime, timedelta
from io import BytesIO
import json
from threading import Barrier
from unittest.mock import patch
from zipfile import ZipFile

from app.db import connect, initialize
from app.metrics import stats
from test_qa_release import POST, ReleaseCase


class Dashboard(ReleaseCase):
    def seed_visits(self, db):
        days = [(date(2026, 5, 1) + timedelta(days=i)).isoformat() for i in range(31)]
        with db:
            db.executemany("INSERT INTO page_views VALUES(?,?,?,?,?)", (
                (f"/{kind}/{n}/", day, kind, "标题", n + 1)
                for day in days for kind in ("blog", "work", "page") for n in range(10)
            ))
        return db.execute("SELECT updated_at FROM site_settings WHERE key='views_history_v1'").fetchone()[0]

    @patch("app.metrics.today", return_value=date(2026, 5, 31))
    def test_history_counts_once_latest_titles_and_backup_skips_derived_json(self, _):
        with closing(connect(self.settings.db)) as db:
            self.assertEqual(self.seed_visits(db), "2026-05-31")
            with db:
                db.execute("UPDATE page_views SET views=100,title='新标题' "
                           "WHERE path='/blog/9/' AND day='2026-05-31'")
            calls = []
            db.set_trace_callback(calls.append)
            result = stats(db, {}, {})
            self.assertEqual(len(calls), 1)
            self.assertEqual(result["total_views"], 31 * 165 + 90)
            self.assertEqual([d["views"] for d in result["daily_30"]], [165] * 29 + [255])
            self.assertEqual(result["top_posts"][0], {
                "title": "新标题", "path": None, "archived": True, "views": 400,
            })
            self.assertEqual(result["top_works"][0]["views"], 310)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM site_settings "
                                        "WHERE key='views_history_v1'").fetchone()[0], 1)
        with ZipFile(BytesIO(self.client.get("/api/studio/backup.zip", headers=self.admin).content)) as archive:
            self.assertNotIn("site/views_history_v1.json", archive.namelist())

    def test_late_data_invalidates_history_rollback_and_restart_rebuild_identical_stats(self):
        with closing(connect(self.settings.db)) as db:
            self.seed_visits(db)
            check = "SELECT updated_at FROM site_settings WHERE key='views_history_v1'"
            db.execute("DELETE FROM page_views WHERE day='2026-05-03'")
            self.assertIsNone(db.execute(check).fetchone())
            db.rollback()
            self.assertIsNotNone(db.execute(check).fetchone())
            changes = [
                "INSERT INTO page_views VALUES('/late/','2026-05-19','page','补录',89)",
                "UPDATE page_views SET views=91 WHERE path='/blog/1/' AND day='2026-05-01'",
                "UPDATE page_views SET day='2026-04-25' WHERE day='2026-05-31' AND path='/work/1/'",
                "DELETE FROM page_views WHERE day='2026-05-06'",
            ]
            for sql in changes:
                with self.subTest(sql=sql):
                    with db:
                        db.execute(sql)
                    self.assertIsNone(db.execute(check).fetchone())
                    before = stats(db, {}, {})
                    self.assertEqual(before["total_views"], db.execute("SELECT SUM(views) FROM page_views").fetchone()[0])
                    initialize(self.settings)
                    self.assertIsNotNone(db.execute(check).fetchone())
                    after = stats(db, {}, {})
                    before.pop("generated_at")
                    after.pop("generated_at")
                    self.assertEqual(after, before)

    def test_stats_single_read_with_utc8_and_empty_defaults(self):
        calls = []
        with closing(connect(self.settings.db)) as db:
            db.set_trace_callback(calls.append)
            got = stats(db, {}, {})
        self.assertEqual(len(calls), 1)
        self.assertTrue(calls[0].strip().startswith("WITH"))
        self.assertEqual(got["daily"], got["daily_30"][-7:])
        self.assertEqual(len(got["daily_30"]), 30)
        self.assertEqual(got["recent_activity"], [])
        self.assertEqual(len(got["overview"]), 13)
        self.assertEqual(set(got["overview"].values()), {0})
        self.assertEqual(datetime.fromisoformat(got["generated_at"]).utcoffset(), timedelta(hours=8))

    @patch("app.metrics.today", return_value=date(2026, 1, 2))
    def test_rolling_month_includes_today_fills_gaps_and_compares_non_overlapping_weeks(self, _):
        with closing(connect(self.settings.db)) as db, db:
            db.executemany("INSERT INTO page_views VALUES(?,?,'page','云隙',?)", [
                ("/", "2025-12-03", 111), ("/", "2025-12-04", 15), ("/", "2025-12-19", 55),
                ("/", "2025-12-20", 7), ("/", "2025-12-26", 9), ("/", "2025-12-27", 4),
                ("/", "2026-01-01", 3), ("/", "2026-01-02", 10), ("/blog/", "2026-01-02", 5),
            ])
        result = self.request("GET", "stats")
        self.assertEqual(result["total_views"], 219)
        self.assertEqual(result["daily_30"][0], {"day": "2025-12-04", "views": 15})
        self.assertEqual(result["daily"], result["daily_30"][-7:])
        self.assertEqual([x["views"] for x in result["daily"]], [4, 0, 0, 0, 0, 3, 15])
        o = result["overview"]
        self.assertEqual([o[k] for k in ("today_views", "yesterday_views", "week_views", "prev_week_views")],
                         [15, 3, 22, 16])

    def test_content_interaction_and_storage_totals(self):
        for state in ("draft", "private", "published"):
            self.save("posts", {**POST, "slug": state, "status": state})
        self.save("notes", {"content": "日记"})
        self.client.post("/api/posts/published/like")
        self.client.post("/api/posts/published/comments", json={"nickname": "秋叶", "content": "记得备份"})
        self.client.post("/api/guestbook", json={"nickname": "晴天", "content": "初次见面"})
        media = self.upload()
        with closing(connect(self.settings.db)) as db, db:
            # 撤下的静态占位行不是会出现在文章库里的草稿。
            db.execute("UPDATE posts SET content_md=NULL WHERE slug='draft'")
        o = self.request("GET", "stats")["overview"]
        self.assertEqual([o[k] for k in ("published_posts", "private_posts", "draft_posts")], [1, 1, 0])
        self.assertEqual([o[k] for k in ("total_likes", "total_guestbook", "total_comments", "total_notes",
                                         "media_count", "media_bytes")], [1, 1, 1, 1, 1, media["size_bytes"]])

    def test_latest_five_merge_by_time_with_only_display_fields(self):
        self.save("posts", POST)
        with closing(connect(self.settings.db)) as db, db:
            for i in range(7, -1, -1):
                values = (str(i), "留言" * 100, "never-send", f"2026-03-10T00:00:0{i}.000+00:00")
                if i % 2:
                    db.execute("INSERT INTO post_comments(post_slug,nickname,content,ip_hash,created_at) "
                               "VALUES('demo',?,?,?,?)", values)
                else:
                    db.execute("INSERT INTO guestbook(mood,paper_style,nickname,content,ip_hash,created_at) "
                               "VALUES('晴','amber',?,?,?,?)", values)
        activity = self.request("GET", "stats")["recent_activity"]
        self.assertEqual([row["nickname"] for row in activity], list("76543"))
        for item in activity:
            self.assertEqual(set(item), {"kind", "id", "nickname", "preview", "target", "created_at"})
            self.assertLessEqual(len(item["preview"]), 100)
            self.assertNotIn("never-send", str(item))
        self.assertEqual(activity[0]["kind"], "comment")
        self.assertEqual(activity[0]["target"], POST["title"])
        self.assertEqual(activity[1]["kind"], "guestbook")


class ColumnShelf(ReleaseCase):
    def test_public_defaults_do_not_infer_private_data_and_admin_is_protected(self):
        self.save("posts", {**POST, "columns": ["个人笔记"], "status": "private"})
        self.assertEqual(self.client.get("/api/columns").json(),
                         {"configured": False, "items": [], "updated_at": None})
        self.assertEqual(self.client.get("/api/studio/columns").status_code, 401)
        self.assertEqual(self.client.put("/api/studio/columns", json={"items": []}).status_code, 401)

    def test_all_themes_roundtrip_and_archive_without_ninth_table(self):
        items = [{"name": "专栏 " + theme, "theme": theme, "order": i, "pinned": not i,
                  "summary": "介绍", "cover": "/images/album.webp"} for i, theme in enumerate(
                      ("tea", "sage", "walnut", "amber", "indigo"))]
        got = self.save("columns", {"items": items, "expected_updated_at": None})
        self.assertEqual(got["items"], items)
        self.assertTrue(got["configured"])
        self.assertEqual(self.request("GET", "columns"), got)
        self.assertEqual(self.client.get("/api/columns").json(), got)
        data = self.client.get("/api/studio/backup.zip", headers=self.admin)
        with ZipFile(BytesIO(data.content)) as archive:
            self.assertEqual(json.loads(archive.read("site/columns.json")), {"items": items})
            tmp = self.settings.db.with_name("snapshot.db")
            tmp.write_bytes(archive.read("kumoma.db"))
        with closing(connect(tmp)) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM sqlite_master WHERE type='table' "
                                        "AND name NOT LIKE 'sqlite_%'").fetchone()[0], 8)
            self.assertEqual(db.execute("SELECT updated_at FROM site_settings WHERE key='columns'").fetchone()[0],
                             got["updated_at"])

    def test_shape_url_duplicate_and_limits(self):
        for bad in ({"name": " "}, {"name": "书" * 33}, {"summary": "文" * 121}, {"theme": "red"},
                    {"order": -1}, {"order": True}, {"pinned": 1}, {"cover": "file:///img.png"},
                    {"cover": "javascript:void(0)"}, {"cover": "https://user@example.org/a"}):
            with self.subTest(bad=bad):
                self.save("columns", {"items": [{"name": "书", **bad}]}, 422)
        self.save("columns", {"items": [{"name": "书"}, {"name": " 书 "}]}, 422)
        many = [{"name": str(i)} for i in range(61)]
        self.save("columns", {"items": many}, 422)
        self.assertEqual(len(self.save("columns", {"items": many[:60]})["items"]), 60)

    def test_two_writers_and_omitted_stale_version_blocked(self):
        initial = self.save("columns", {"items": []})
        barrier = Barrier(2)

        def write(name):
            barrier.wait(timeout=5)
            return self.client.put("/api/studio/columns", headers=self.admin,
                                   json={"items": [{"name": name}], "expected_updated_at": initial["updated_at"]})

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(write, ("晨曦", "微风")))
        self.assertEqual(sorted(x.status_code for x in responses), [200, 409])
        winner = next(x.json() for x in responses if x.status_code == 200)
        self.assertGreater(winner["updated_at"], initial["updated_at"])
        self.save("columns", {"items": []}, 409)
        self.save("columns", {"items": [], "expected_updated_at": None}, 409)
        self.assertEqual(self.client.get("/api/columns").json(), winner)

    def test_managed_cover_blocks_deletion_until_removed_and_cannot_reattach_deleted_image(self):
        media = self.upload()
        data = {"items": [{"name": "云隙", "cover": media["url"] + "?v=2#cover"}]}
        first = self.save("columns", data)
        detail = self.delete(media, 409)["detail"]
        self.assertEqual(detail["code"], "MEDIA_IN_USE")
        self.assertEqual(detail["settings"], ["专栏书架"])
        self.assertEqual(self.client.get(media["url"]).status_code, 200)
        empty = self.save("columns", {"items": [], "expected_updated_at": first["updated_at"]})
        self.delete(media)
        self.assertUnavailable("columns", {**data, "expected_updated_at": empty["updated_at"]})
