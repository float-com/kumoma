from contextlib import closing
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image, PngImagePlugin
import yaml

from app.csdn_migration import ArchiveError, digest, display_copy, migrate
from app.db import connect
from app.media import MAX_SIZE
from scripts.migrate_csdn_archive import serve


def png(color, size=(10, 20), **kwargs):
    data = BytesIO()
    Image.new("RGB", size, color).save(data, "PNG", **kwargs)
    return data.getvalue()


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.archive = self.root / "raw"
        self.organized = self.root / "organized"
        self.policy = self.root / "allowlist.json"
        self.workspace = self.root / "isolated"
        self.rows = []
        self.samples = {}
        self.public_pic = png("blue", (2050, 10))
        self.add("10", "public", self.public_pic, columns=["专栏乙", "专栏甲"])
        self.add("11", "public", html=True)
        self.add("12", "private", png("red"))
        self.add("13", "read_need_vip", png("green"))
        self.pin()

    def add(self, key, access, data=None, columns=None, html=False):
        folder = self.archive / "文章" / key
        folder.mkdir(parents=True)
        head = dict(title="样稿" + key, date="2024-02-01T01:02:03+08:00", source_visibility=access,
                    source_url=f"https://blog.csdn.net/test/article/details/{key}", tags=["标签"],
                    categories=columns or [], draft=access != "public")
        body = "原文  \n"
        ext = ".html" if html else ".md"
        row = dict(id=key, title=head["title"], description="摘要", publishedAt=head["date"], url=head["source_url"],
                   tags=head["tags"], columns=head["categories"], csdnReadType=access, visibility=access,
                   csdnStatus="64" if access == "private" else "1", directory=f"文章/{key}", images=[], covers=[],
                   files={"source": "原始" + ext, "migration": "迁站" + ext}, sha256={},
                   sourceFormat="html" if html else "markdown", status="needs_review" if html else "complete")
        if data:
            name = digest(data)[:24] + ".png"
            for dest in (folder / "images", self.organized / "图片" / key):
                dest.mkdir(parents=True)
                (dest / name).write_bytes(data)
            link = f"https://example.org/{key}.png"
            pic = dict(fileName=name, bytes=len(data), sourceUrl=link)
            row.update(cover=pic, covers=[pic], images=[{**pic, "url": link}])
            head["cover"] = "./images/" + name
            body += f"[![水印](./images/{name}#pic_center)]({link})\n"
        markdown = ("---\n" + yaml.safe_dump(head, allow_unicode=True) + "---\n\n" + body).encode()
        for kind, name in row["files"].items():
            raw = b"<p>HTML</p>" if html else markdown
            (folder / name).write_bytes(raw)
            row["sha256"][kind] = digest(raw)
        desktop = markdown.replace(b"./images/", f"../图片/{key}/".encode())
        for column in columns or ["未分类"]:
            path = self.organized / column / f"{key}.md"
            path.parent.mkdir(exist_ok=True, parents=True)
            path.write_bytes(desktop)
        if access == "public":
            self.samples[key] = digest(desktop)
        self.rows.append(row)

    def pin(self):
        for row in self.rows:
            path = self.archive / "文章" / row["id"] / "metadata.json"
            path.write_bytes(json.dumps(row).encode())
        manifest = dict(version=1, articles=self.rows, failures=[], expectedCount=len(self.rows),
                        counts={"archived": len(self.rows)})
        raw = json.dumps(manifest).encode()
        (self.archive / "manifest.json").write_bytes(raw)
        counts = {"public": len(self.rows) - 2, "private": 1, "read_need_vip": 1, "restricted_images": 2}
        policy = dict(manifest_sha256=digest(raw), samples=self.samples, counts=counts)
        self.policy.write_bytes(json.dumps(policy).encode())

    def preview(self):
        return migrate(self.archive, self.organized, self.policy, workspace=self.workspace)

    def test_dry_run_verifies_all_inputs_without_settings_or_writes(self):
        with patch("app.config.dotenv_values", side_effect=AssertionError), patch(
            "app.csdn_migration.initialize", side_effect=AssertionError
        ):
            plan = migrate(self.archive, self.organized, self.policy)
        self.assertEqual((plan["workers"], plan["over_2048"], plan["cleaned"]), (2, 1, 0))
        self.assertFalse(self.workspace.exists())
        self.assertNotIn("样稿", json.dumps(plan, ensure_ascii=False))

    def test_idempotent_preview_preserves_history_and_repairs_missing_files(self):
        result = self.preview()
        self.assertEqual((result["inserted"], result["unique_images"]), (2, 1))
        database = self.workspace / "kumoma.db"
        ledger = json.loads((self.workspace / "ledger.json").read_bytes())
        self.assertEqual(ledger["state"], "complete")
        self.assertEqual(ledger["objects"][0]["display_sha256"], digest(self.public_pic))
        with closing(connect(database)) as db, db:
            post, other = db.execute("SELECT * FROM posts ORDER BY source_id")
            self.assertEqual(json.loads(post["columns_json"]), ["专栏乙", "专栏甲"])
            self.assertEqual(post["category"], "专栏乙")
            self.assertEqual((other["category"], other["columns_json"]), ("未分类", "[]"))
            self.assertEqual((post["source_platform"], post["source_id"], post["migrated_from"]),
                             ("csdn", "10", "CSDN"))
            self.assertEqual(post["original_url"], self.rows[0]["url"])
            self.assertEqual(post["published_at"], "2024-01-31T17:02:03.000+00:00")
            self.assertRegex(post["cover"], r"^/uploads/202402/[0-9a-f]{32}\.png$")
            self.assertEqual(post["content_md"], f'原文  \n[![水印]({post["cover"]}#pic_center)]({post["cover"]})\n')
            target = self.workspace / post["cover"].lstrip("/")
            self.assertEqual(target.read_bytes(), self.public_pic)
            target.unlink()
            db.execute("UPDATE posts SET slug='revised', likes=9 WHERE source_id='10'")
        result = self.preview()
        self.assertEqual((result["inserted"], result["skipped"], result["written_images"]), (0, 2, 1))
        self.assertEqual(target.read_bytes(), self.public_pic)
        with closing(connect(database)) as db:
            saved = db.execute("SELECT * FROM posts WHERE slug='revised'").fetchone()
            self.assertEqual(saved["likes"], 9)
            for field in ("id", "created_at", "updated_at", "published_at"):
                self.assertEqual(saved[field], post[field])
            self.assertEqual(db.execute("SELECT COUNT(*) FROM media_assets").fetchone()[0], 1)

    def test_restricted_images_rejected_even_from_public_cover(self):
        self.add("14", "public", png("red"))
        self.rows[-1]["images"] = []
        self.pin()
        with self.assertRaisesRegex(ArchiveError, "受限图片存在交集"):
            self.preview()
        self.assertFalse(self.workspace.exists())

    def test_private_and_subscriber_never_allowed(self):
        for key in ("12", "13"):
            with self.subTest(key=key):
                self.samples[key] = "0" * 64
                self.pin()
                with self.assertRaisesRegex(ArchiveError, "受限文章"):
                    self.preview()
                del self.samples[key]
                self.assertFalse(self.workspace.exists())

    def test_conflicting_permissions_and_snapshot_counts_block(self):
        self.rows[0]["csdnReadType"] = "private"
        self.pin()
        with self.assertRaisesRegex(ArchiveError, "清单权限冲突"):
            self.preview()
        self.rows[0]["csdnReadType"] = "public"
        self.pin()
        payload = json.loads(self.policy.read_bytes())
        payload["counts"]["private"] = 0
        self.policy.write_bytes(json.dumps(payload).encode())
        with self.assertRaisesRegex(ArchiveError, "数量不一致"):
            self.preview()
        self.assertFalse(self.workspace.exists())

    def test_digest_required_for_manifest_source_html_conversion_images_and_duplicate_columns(self):
        for path in [self.archive / "manifest.json", self.archive / "文章/10/原始.md",
                     self.organized / "未分类/11.md", self.organized / "专栏甲/10.md",
                     next((self.organized / "图片/10").glob("*"))]:
            with self.subTest(suffix=path.suffix):
                data = path.read_bytes()
                path.write_bytes(data[:-1] + b"!")
                with self.assertRaisesRegex(ArchiveError, "SHA-256"):
                    self.preview()
                path.write_bytes(data)
                self.assertFalse(self.workspace.exists())

    def test_directory_escape_and_reuse_of_non_preview_directory_blocked(self):
        self.rows[0]["files"]["source"] = "../原始.md"
        self.pin()
        with self.assertRaisesRegex(ArchiveError, "路径"):
            self.preview()
        with self.assertRaisesRegex(ArchiveError, "重叠"):
            migrate(self.archive, self.organized, self.policy, workspace=self.archive / "unsafe")
        self.workspace.mkdir()
        (self.workspace / "kumoma.db").write_bytes(b"untouched")
        with self.assertRaisesRegex(ArchiveError, "已被占用"):
            self.preview()
        self.assertEqual((self.workspace / "kumoma.db").read_bytes(), b"untouched")

    def test_interrupt_then_resume_and_reject_existing_private_row(self):
        with patch("app.csdn_migration.insert_post", side_effect=RuntimeError("stop")):
            with self.assertRaises(RuntimeError):
                self.preview()
        self.assertEqual(json.loads((self.workspace / "ledger.json").read_bytes())["state"], "verified")
        self.assertEqual(self.preview()["inserted"], 2)
        with closing(connect(self.workspace / "kumoma.db")) as db, db:
            db.execute("UPDATE posts SET status='private' WHERE source_id='11'")
        with self.assertRaisesRegex(ArchiveError, "可见性"):
            self.preview()
        with closing(connect(self.workspace / "kumoma.db")) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM posts WHERE status='private'").fetchone()[0], 1)

    def test_loopback_serves_only_verified_objects(self):
        self.preview()
        url = json.loads((self.workspace / "ledger.json").read_bytes())["objects"][0]["url"]
        unknown = self.workspace / "uploads/202402" / ("a" * 32 + ".png")
        unknown.write_bytes(b"unlisted")
        with patch("uvicorn.run") as run:
            serve(self.workspace, 8181)
        self.assertEqual(run.call_args.kwargs, {"host": "127.0.0.1", "port": 8181, "access_log": False})
        with TestClient(run.call_args.args[0], base_url="http://127.0.0.1") as client:
            self.assertEqual(client.get(url).content, self.public_pic)
            self.assertEqual(client.get(url, headers={"Host": "unknown.invalid"}).status_code, 400)
            for path in ("/ledger.json", "/kumoma.db", "/uploads/", "/uploads/202402/" + unknown.name):
                self.assertEqual(client.get(path).status_code, 404)

    def test_image_cleaning_respects_resolution_orientation_and_safe_metadata(self):
        info = PngImagePlugin.PngInfo()
        info.add_text("date:create", "2024-01-01")
        ordinary = png("cyan", (3000, 2), pnginfo=info)
        self.assertEqual(display_copy(ordinary, ".png").data, ordinary)
        exif = Image.Exif()
        exif[274] = 6
        exif[272] = "test camera"
        data = png("blue", (20, 2100), exif=exif)
        clean = display_copy(data, ".png")
        self.assertEqual(clean.original_sha256, digest(data))
        self.assertNotEqual(clean.original_sha256, clean.display_sha256)
        with Image.open(BytesIO(clean.data)) as image:
            self.assertFalse(image.getexif())
            self.assertEqual(image.size, (2100, 20))
            self.assertEqual(image.getpixel((0, 0)), (0, 0, 255))

    def test_rejects_large_images(self):
        with self.assertRaisesRegex(ArchiveError, "8 MiB"):
            display_copy(b"0" * (MAX_SIZE + 1), ".png")
        with patch("app.csdn_migration.Image.open") as opened:
            image = opened.return_value.__enter__.return_value
            image.width, image.height = 8000, 4001
            with self.assertRaisesRegex(ArchiveError, "3200"):
                display_copy(b"", ".png")
            image.load.assert_not_called()
