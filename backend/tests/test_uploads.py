"""附件与 COS 直传契约，所有文件和 SQLite 数据只写临时目录。"""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from io import BytesIO
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from PIL.PngImagePlugin import PngInfo

from app.auth import token
from app.config import Settings
from app.db import connect
from app.media import FILE_LIMIT, VIDEO_LIMIT, CosMediaStorage, checked_key

# main 有供 Uvicorn 使用的模块级实例。单独执行本测试也不读取开发机站点配置。
with patch("app.config.dotenv_values", return_value={}):
    from app.main import MAX_BODY, create_app


FILES = "/api/studio/upload/file"
MEDIA = "/api/studio/media"
PRESIGN = MEDIA + "/presign"
COMPLETE = MEDIA + "/complete"
MP4 = b"\0\0\0\x18ftypisom"
VIDEO = {"filename": "演示.mp4", "content_type": "video/mp4", "size_bytes": len(MP4)}


def picture(fmt, **options):
    output = BytesIO()
    Image.new("RGB", (2400, 24), "orange").save(output, fmt, **options)
    return output.getvalue()


class UploadTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.settings = Settings(password="unused", secret="a" * 40, uploads=root / "uploads", db=root / "test.db")
        self.app = create_app(self.settings)
        self.client = self.enterContext(TestClient(self.app))
        self.admin = {"Authorization": "Bearer " + token(self.settings.secret)["access_token"]}

    def use_cos(self):
        self.cos = MagicMock()
        self.cos.get_presigned_url.return_value = "https://object.example.invalid/test?signed"
        self.cos.head_object.return_value = {"Content-Length": str(len(MP4)), "Content-Type": "video/mp4"}
        self.cos.get_object.side_effect = lambda **_: {"Body": BytesIO(MP4)}
        cfg = replace(self.settings, media_storage="cos", cos_bucket="sample-123", cos_region="ap-shanghai",
                      cos_secret_id="mock", cos_secret_key="mock", cos_prefix="demo/video",
                      cos_cdn_base="https://cdn.example.invalid")
        self.store = self.app.state.media_storage = CosMediaStorage(cfg, client=self.cos)

    def raw(self, name, mime, data, kind):
        return self.client.post(FILES, headers={**self.admin, "Content-Type": mime}, content=data,
                                params={"kind": kind, "filename": name})

    def presign(self, **changes):
        return self.client.post(PRESIGN, json={**VIDEO, **changes}, headers=self.admin)

    def complete(self, key, **changes):
        body = {"key": key, "filename": VIDEO["filename"], "content_type": VIDEO["content_type"], **changes}
        return self.client.post(COMPLETE, json=body, headers=self.admin)

    def media(self):
        return self.client.get(MEDIA, headers=self.admin).json()

    def test_authentication_before_parsing_and_local_mode(self):
        for url in (FILES, PRESIGN, COMPLETE):
            self.assertEqual(self.client.post(url, content=b"!").status_code, 401)
        self.assertEqual(self.presign(size_bytes=VIDEO_LIMIT).json(), {"mode": "local", "max_bytes": FILE_LIMIT})
        self.assertEqual(self.complete("fake").status_code, 400)

    def test_file_formats_serve_canonical_mime_and_delete(self):
        for kind, name, mime, content, canonical in [
            ("pdf", "简历 PDF.PDF", "application/pdf", b"%PDF-1.7", "application/pdf"),
            ("audio", "file.mp3", "audio/mpeg", b"ID3", "audio/mpeg"),
            ("audio", "file.mp3", "audio/mp3", b"\xff\xfb", "audio/mpeg"),
            ("audio", "file.mp3", "audio/mpeg", b"\xff\xf3", "audio/mpeg"),
            ("audio", "file.mp3", "audio/mpeg", b"\xff\xf2", "audio/mpeg"),
            ("audio", "file.m4a", "audio/x-m4a", b"\0\0\0\x18ftypM4A ", "audio/mp4"),
            ("audio", "file.wav", "audio/x-wav", b"RIFF\0\0\0\0WAVE", "audio/wav"),
            ("audio", "file.ogg", "audio/ogg", b"OggS", "audio/ogg"),
            ("video", "file.mp4", "video/mp4", MP4, "video/mp4"),
            ("video", "file.webm", "video/webm", b"\x1a\x45\xdf\xa3", "video/webm"),
        ]:
            with self.subTest(filename=name):
                response = self.raw(name, mime, content, kind)
                self.assertEqual(response.status_code, 201, response.text)
                item = response.json()
                self.assertEqual((item["filename"], item["mime_type"], item["size_bytes"]),
                                 (name, canonical, len(content)))
                self.assertRegex(item["url"], r"^/uploads/\d{6}/[0-9a-f]{32}\.[a-z0-9]+$")
                file = self.client.get(item["url"])
                self.assertEqual((file.headers["content-type"], file.content), (canonical, content))
                self.assertEqual(file.headers["x-content-type-options"], "nosniff")
                self.assertEqual(self.client.delete(f"{MEDIA}/{item['id']}", headers=self.admin).status_code, 204)
                self.assertEqual(self.client.get(item["url"]).status_code, 404)
        self.assertEqual(self.media(), [])

    def test_local_download_sandbox_and_pdf_attachment(self):
        pdf = self.raw("cv.pdf", "application/pdf", b"%PDF-1.7", "pdf").json()["url"]
        sound = self.raw("sound.ogg", "audio/ogg", b"OggS", "audio").json()["url"]
        for url in [pdf, sound]:
            for response in (self.client.head(url), self.client.get(url, headers={"Range": "bytes=0-2"})):
                self.assertIn(response.status_code, (200, 206))
                self.assertEqual(response.headers["x-content-type-options"], "nosniff")
                self.assertIn("sandbox", response.headers["content-security-policy"])
                self.assertEqual(response.headers.get("content-disposition"), "attachment" if url == pdf else None)

    def test_multipart_and_ten_mib_raw_boundary(self):
        self.assertEqual(MAX_BODY, 10 * 1024**2)
        result = self.client.post(FILES, files={"file": ("cv.pdf", b"%PDF-1.4", "application/pdf")},
                                  data={"kind": "pdf"}, headers=self.admin)
        self.assertEqual(result.status_code, 201, result.text)
        payload = MP4.ljust(MAX_BODY, b"0")
        self.assertEqual(self.raw("v.mp4", "video/mp4", payload, "video").status_code, 201)
        self.assertEqual(self.raw("v.mp4", "video/mp4", payload + b"0", "video").status_code, 413)
        wrapped = self.client.post(FILES, files={"file": ("v.mp4", payload, "video/mp4")}, headers=self.admin)
        self.assertEqual(wrapped.status_code, 413)
        self.assertEqual(len(self.media()), 2)

    def test_downloadable_image_preserves_pixels_metadata_and_exact_bytes(self):
        exif = Image.Exif()
        exif[270] = "synthetic-description"
        second = Image.new("RGB", (2400, 24), "blue")
        for name, mime, payload, suffix in [
            ("高清原件.PNG", "image/png", picture("PNG"), ".png"),
            ("camera.jpeg", "image/jpeg", picture("JPEG", exif=exif), ".jpg"),
            ("web.webp", "image/webp", picture("WEBP", lossless=True), ".webp"),
            ("move.gif", "image/gif", picture("GIF", save_all=True, append_images=[second]), ".gif"),
        ]:
            with self.subTest(name=name):
                response = self.raw(name, mime, payload, "image")
                self.assertEqual(response.status_code, 201, response.text)
                item = response.json()
                self.assertEqual((item["filename"], item["mime_type"], item["size_bytes"]), (name, mime, len(payload)))
                self.assertTrue(item["url"].endswith(suffix))
                served = self.client.get(item["url"])
                self.assertEqual((served.headers["content-type"], served.content), (mime, payload))
                self.assertNotIn("saved_percent", item)
        self.assertEqual(len(self.media()), 4)

    def test_original_image_ten_mib_and_preview_eight_mib_remain_separate(self):
        # 生成带合法辅助块、刚好 10 MiB 的 PNG，不依赖文件末尾的无效填充。
        info = PngInfo()
        info.add(b"paDd", bytes(FILE_LIMIT - len(picture("PNG")) - 12))
        payload = picture("PNG", pnginfo=info)
        self.assertEqual(len(payload), FILE_LIMIT)
        original = self.raw("photo.png", "image/png", payload, "image")
        self.assertEqual(original.status_code, 201, original.text)
        self.assertEqual(self.client.get(original.json()["url"]).content, payload)
        self.assertEqual(self.raw("photo.png", "image/png", payload + b"x", "image").status_code, 413)
        limited = self.client.post("/api/studio/upload", headers=self.admin,
                                   files={"file": ("photo.png", payload[:8 * 1024**2 + 1], "image/png")})
        self.assertEqual(limited.status_code, 413)
        self.assertEqual(len(self.media()), 1)

    def test_original_image_requires_explicit_kind_and_full_image_validation(self):
        png = picture("PNG")
        invalid = [
            ("x.svg", "image/svg+xml", b"<svg/>"), ("x.png", "image/png", b"<svg/>"),
            ("x.png", "image/jpeg", png), ("x.png", "image/png", png[:40]),
            ("x.webp", "image/webp", b"RIFF\0\0\0\0WEBP"), ("x.gif", "image/gif", b"GIF89a"),
            ("x.jpg", "image/jpeg", b"\xff\xd8\xff"), ("x.pdf", "application/pdf", b"%PDF-"),
            ("../x.png", "image/png", png), ("x.png.svg", "image/png", png),
        ]
        for name, mime, payload in invalid:
            with self.subTest(name=name):
                self.assertIn(self.raw(name, mime, payload, "image").status_code, (415, 422))
        no_kind = self.client.post(FILES, headers=self.admin, files={"file": ("x.png", png, "image/png")})
        self.assertEqual(no_kind.status_code, 415)
        huge = BytesIO()
        Image.new("1", (8001, 4000)).save(huge, "PNG")
        self.assertEqual(self.raw("x.png", "image/png", huge.getvalue(), "image").status_code, 413)
        self.assertFalse(any(self.settings.uploads.iterdir()))
        self.assertEqual(self.media(), [])

    def test_cos_download_original_disposition_does_not_change_preview(self):
        self.use_cos()
        data = picture("JPEG")
        form = {"file": ("原图.jpeg", data, "image/jpeg")}
        uploaded = self.client.post(FILES, data={"kind": "image"}, headers=self.admin, files=form)
        self.assertEqual(uploaded.status_code, 201, uploaded.text)
        args = self.cos.put_object.call_args.kwargs
        self.assertEqual(args["ContentDisposition"], 'attachment; filename="image.jpg"')
        self.assertEqual((args["ContentType"], args["Body"]), ("image/jpeg", data))
        preview = self.client.post("/api/studio/upload", headers=self.admin, files=form)
        self.assertEqual(preview.status_code, 201, preview.text)
        self.assertNotIn("ContentDisposition", self.cos.put_object.call_args.kwargs)
        self.assertIn("saved_percent", preview.json())

    def test_rejects_spoofed_headers_types_paths_and_svg(self):
        for name, mime, payload, kind in [
            ("bad.svg", "image/svg+xml", b"<svg/>", "pdf"),
            ("bad.svg", "application/pdf", b"%PDF-1.7", "pdf"),
            ("bad.pdf", "application/pdf", b"<svg/>", "pdf"),
            ("bad.pdf", "text/html", b"%PDF-1.7", "pdf"),
            ("bad.mp3", "audio/mpeg", b"OggS", "audio"),
            ("bad.wav", "audio/wav", b"RIFF\0\0\0\0WEBP", "audio"),
            ("bad.m4a", "audio/mp4", b"ftyp", "audio"),
            ("bad.mp4", "video/mp4", b"\0\0\0\0nope", "video"),
            ("bad.webm", "video/webm", MP4, "video"),
            ("bad.mp4", "video/mp4", MP4, "audio"),
            ("../cv.pdf", "application/pdf", b"%PDF-1.7", "pdf"),
            ("dir\\cv.pdf", "application/pdf", b"%PDF-1.7", "pdf"),
        ]:
            with self.subTest(filename=name):
                self.assertIn(self.raw(name, mime, payload, kind).status_code, (415, 422))
        for suffix in ("dead.svg", "../else.pdf", "a" * 32 + ".svg", "a" * 32 + ".mp4?x"):
            with self.assertRaises(HTTPException):
                checked_key("/uploads/202601/" + suffix, "/uploads/")
        self.assertFalse(any(self.settings.uploads.iterdir()))
        self.assertEqual(self.media(), [])

    def test_cos_attachments_and_video_must_use_presigned_put(self):
        self.use_cos()
        self.assertEqual(self.raw("v.mp4", "video/mp4", MP4, "video").status_code, 400)
        self.cos.put_object.assert_not_called()
        item = self.raw("cv.pdf", "application/pdf", b"%PDF-1.7", "pdf").json()
        args = self.cos.put_object.call_args.kwargs
        self.assertEqual(args["ContentDisposition"], 'attachment; filename="resume.pdf"')
        self.assertEqual(item["url"], self.store.settings.cos_cdn_base + "/" + args["Key"])
        self.assertEqual(self.raw("sample.ogg", "audio/ogg", b"OggS", "audio").status_code, 201)
        audio = self.cos.put_object.call_args.kwargs
        self.assertEqual(audio["ContentDisposition"], 'attachment; filename="audio.ogg"')
        self.assertEqual(audio["ContentType"], "audio/ogg")
        self.assertFalse(any(self.settings.uploads.iterdir()))

    def test_cos_presign_strict_inputs_and_headers(self):
        self.use_cos()
        for bad in ({"size_bytes": 0}, {"size_bytes": VIDEO_LIMIT + 1}, {"size_bytes": True},
                    {"size_bytes": "12"}, {"filename": "bad.svg"}, {"filename": "../evil.mp4"},
                    {"content_type": "video/webm"}, {"content_type": "image/svg+xml"}, {"extra": "bad"}):
            self.assertIn(self.presign(**bad).status_code, (415, 422))
        self.cos.get_presigned_url.assert_not_called()
        result = self.presign(filename="v.webm", content_type="video/webm", size_bytes=VIDEO_LIMIT).json()
        self.assertEqual(result["mode"], "cos")
        self.assertRegex(result["key"], r"^demo/video/\d{6}/[a-f0-9]{32}\.webm$")
        self.assertEqual(result["public_url"], self.store.settings.cos_cdn_base + "/" + result["key"])
        self.assertEqual(result["expires_in"], 300)
        self.assertEqual(result["confirm_expires_in"], 420)
        self.assertEqual(result["upload_url"], self.cos.get_presigned_url.return_value)
        self.cos.get_presigned_url.assert_called_once_with(
            Bucket="sample-123", Key=result["key"], Method="PUT", Expired=300, SignHost=True,
            Headers={"Content-Type": "video/webm", "Content-Length": str(VIDEO_LIMIT),
                     "x-cos-forbid-overwrite": "true"})
        self.assertEqual(self.media(), [])

    def test_cos_completion_concurrent_idempotence_and_no_resurrection_after_delete(self):
        self.use_cos()
        signed = self.presign().json()
        key = signed["key"]
        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = pool.map(self.complete, [key, key])
        self.assertEqual((first.status_code, second.status_code), (200, 200))
        self.assertEqual(first.json(), second.json())
        self.assertEqual(first.json()["url"], signed["public_url"])
        self.assertEqual(first.json()["size_bytes"], len(MP4))
        self.assertEqual(self.media(), [first.json()])
        self.cos.head_object.assert_called_once_with(Bucket="sample-123", Key=key)
        self.cos.put_object.assert_not_called()
        self.client.delete(f"{MEDIA}/{first.json()['id']}", headers=self.admin)
        self.assertEqual(self.complete(key).status_code, 409)
        self.assertEqual(self.media(), [])

    def test_cos_ticket_binding_capacity_and_expiry(self):
        self.use_cos()
        with patch("app.media.monotonic", return_value=100) as clock, patch("app.media.VIDEO_CAPACITY", 1):
            key = self.presign().json()["key"]
            self.assertEqual(self.presign().status_code, 429)
            self.assertEqual(self.complete(key, filename="other.mp4").status_code, 400)
            self.assertEqual(self.complete(key, content_type="video/webm").status_code, 400)
            for fake in ("../" + key, key.replace("demo/", ""), key + "%2F", key + ".mp4"):
                self.assertEqual(self.complete(fake).status_code, 400)
            clock.return_value = 520  # 300 秒上传凭据 + 120 秒确认宽限，容量仍受限。
            self.assertEqual(self.complete(key).status_code, 400)
            self.assertEqual(self.presign().status_code, 200)
        self.cos.head_object.assert_not_called()
        self.cos.delete_object.assert_not_called()

    def test_cos_confirm_grace_range_and_forbid_overwrite(self):
        self.use_cos()
        stream = BytesIO(MP4 + b"never downloaded")
        body = MagicMock()
        body.get_raw_stream.return_value = stream
        self.cos.get_object.side_effect = lambda **_: {"Body": body}
        with patch("app.media.monotonic", return_value=0) as clock:
            filename = "来自\u202e相机.mp4"
            signed = self.presign(filename=filename).json()
            self.assertEqual(signed["expires_in"], 300)
            self.assertEqual(signed["headers"], {"Content-Type": "video/mp4", "x-cos-forbid-overwrite": "true"})
            self.assertEqual(self.cos.get_presigned_url.call_args.kwargs["Headers"],
                             {**signed["headers"], "Content-Length": str(len(MP4))})
            clock.return_value = 300.2
            result = self.complete(signed["key"], filename=filename)
            self.assertEqual(result.status_code, 200)
            self.assertIs(result.json()["deleting"], False)
            self.assertEqual(result.json()["filename"], "来自相机.mp4")
            self.assertNotIn("相机", result.json()["url"])
            self.assertIs(self.complete(signed["key"], filename=filename).json()["deleting"], False)
        self.cos.get_object.assert_called_once_with(Bucket="sample-123", Key=signed["key"], Range="bytes=0-11")
        self.assertTrue(stream.closed)

    def test_cos_header_timeout_retry_and_webm_magic(self):
        self.use_cos()
        binary = b"\x1a\x45\xdf\xa3" + b"\0" * 8
        video = {"filename": "demo.webm", "content_type": "video/webm"}
        self.cos.head_object.return_value = {"ContentLength": len(binary), "ContentType": "video/webm"}
        key = self.presign(**video).json()["key"]
        self.cos.get_object.side_effect = [TimeoutError("never echo SDK details"), {"Body": BytesIO(binary)}]
        first = self.complete(key, **video)
        self.assertEqual(first.status_code, 502)
        self.assertEqual(first.headers["Retry-After"], "1")
        self.assertNotIn("never echo", first.text)
        self.assertEqual(self.media(), [])
        self.cos.delete_object.assert_not_called()
        self.assertEqual(self.complete(key, **video).status_code, 200)
        self.assertEqual(self.media()[0]["mime_type"], "video/webm")

    def test_cos_invalid_range_response_does_not_commit_or_discard(self):
        self.use_cos()
        key = self.presign().json()["key"]
        bad_stream = MagicMock(spec=BytesIO)
        bad_stream.read.return_value = None
        self.cos.get_object.side_effect = [{"Body": bad_stream}, {"Body": MP4}]
        self.assertEqual(self.complete(key).status_code, 502)
        bad_stream.read.assert_called_once_with(12)
        bad_stream.close.assert_called_once()
        self.assertEqual(self.media(), [])
        self.cos.delete_object.assert_not_called()
        self.assertEqual(self.complete(key).status_code, 200)
        self.assertEqual(len(self.media()), 1)

    def test_cos_header_mismatch_and_cleanup_failure_keep_business_error(self):
        self.use_cos()
        self.cos.delete_object.side_effect = RuntimeError("never log SDK details")
        for ext, content, expected in (("mp4", b"ftyp" + b"\0" * 8, 415), ("webm", MP4, 415),
                                       ("mp4", b"", 400)):
            video = {"filename": "demo." + ext, "content_type": "video/" + ext}
            key = self.presign(**video).json()["key"]
            self.cos.head_object.return_value = {"ContentLength": len(content), "ContentType": video["content_type"]}
            self.cos.get_object.side_effect = lambda **_: {"Body": BytesIO(content)}
            with self.assertLogs(level="WARNING") as messages:
                result = self.complete(key, **video)
            self.assertEqual(result.status_code, expected)
            self.assertNotIn("never log", str(messages.output) + result.text)
            self.cos.delete_object.assert_called_with(Bucket="sample-123", Key=key)
            self.assertEqual(self.complete(key, **video).status_code, 400)
        self.assertEqual(len(self.media()), 0)
        self.assertEqual(self.cos.get_object.call_count, 2)

    def test_mixed_case_mime_parameters_and_file_bidi(self):
        for name, mime, payload, kind, canonical in [
            ("项目\u202e说明.pdf", "Application/PDF; charset=binary", b"%PDF-1.7", "pdf", "application/pdf"),
            ("图示.png", "IMAGE/PNG; charset=binary", picture("PNG"), "image", "image/png"),
            ("演示.mp4", "Video/Mp4; codecs=avc1", MP4, "video", "video/mp4"),
        ]:
            result = self.raw(name, mime, payload, kind)
            self.assertEqual(result.status_code, 201, result.text)
            info = result.json()
            self.assertEqual(info["filename"], name.replace("\u202e", ""))
            self.assertIs(info["deleting"], False)
            self.assertEqual(info["mime_type"], canonical)
            self.assertNotIn(name, info["url"])
        preview = self.client.post("/api/studio/upload", headers=self.admin,
                                   files={"file": ("pic.png", picture("PNG"), "Image/PNG; x=y")})
        self.assertEqual(preview.status_code, 201)
        self.assertIs(preview.json()["deleting"], False)
        self.assertEqual(self.raw("x.pdf", "text/plain; app=application/pdf", b"%PDF-1.7", "pdf").status_code, 415)

    def test_animated_metadata_refused_without_rewriting_clean_bytes(self):
        def animation(fmt, **options):
            output = BytesIO()
            a, b = [Image.new("RGB", (12, 12), color) for color in ("gold", "white")]
            a.save(output, fmt, save_all=True, append_images=[b], duration=[80, 140], loop=0, **options)
            return output.getvalue()

        def upload(ext, content, original):
            if original:
                return self.raw("a." + ext, "image/" + ext, content, "image")
            return self.client.post("/api/studio/upload", headers=self.admin,
                                    files={"file": ("a." + ext, content, "image/" + ext)})

        gif = animation("GIF")
        for ext, clean in [("gif", gif), ("webp", animation("WEBP"))]:
            for original in (False, True):
                with self.subTest(ext=ext, original=original, clean=True):
                    result = upload(ext, clean, original)
                    self.assertEqual(result.status_code, 201, result.text)
                    self.assertEqual(self.client.get(result.json()["url"]).content, clean)
        exif = Image.Exif()
        exif[271] = "camera model"
        for ext, dirty in [("gif", animation("GIF", comment=b"device info")),
                           ("gif", gif[:-1] + b"\x21\xfe\x04late\0;"),
                           ("webp", animation("WEBP", exif=exif.tobytes())),
                           ("webp", animation("WEBP", xmp=b"<x>location</x>"))]:
            for original in (False, True):
                with self.subTest(ext=ext, original=original, clean=False):
                    result = upload(ext, dirty, original)
                    self.assertEqual(result.status_code, 415, result.text)
                    self.assertIn("清除元数据", result.json()["detail"])
        self.assertEqual(len(self.media()), 4)
        self.assertEqual(len(list(self.settings.uploads.glob("*/*"))), 4)

    def test_static_gif_and_webp_metadata_stripped_except_original_downloads(self):
        def small(fmt, **kwargs):
            out = BytesIO()
            Image.new("RGB", (32, 16), "gold").save(out, fmt, **kwargs)
            return out.getvalue()

        def preview(ext, content):
            response = self.client.post("/api/studio/upload", headers=self.admin,
                                        files={"file": ("a." + ext, content, "image/" + ext)})
            self.assertEqual(response.status_code, 201, response.text)
            return self.client.get(response.json()["url"]).content

        gif = small("GIF")
        exif = Image.Exif()
        exif[271] = "device-info"
        for ext, dirty in [("gif", gif[:-1] + b"\x21\xfe\x0bdevice-info\0;"),
                           ("gif", gif[:-1] + b"\x21\xff\x0bXMP DataXMP\x0bdevice-info\0;"),
                           ("gif", small("GIF", comment=b"device-info")),
                           ("webp", small("WEBP", exif=exif.tobytes())),
                           ("webp", small("WEBP", xmp=b"<x>device-info</x>"))]:
            with self.subTest(ext=ext):
                cleaned = preview(ext, dirty)
                self.assertNotIn(b"device-info", cleaned)
                with Image.open(BytesIO(cleaned)) as image:
                    self.assertEqual(image.size, (32, 16))
                    self.assertFalse(image.getexif())
                original = self.raw("a." + ext, "image/" + ext, dirty, "image")
                self.assertEqual(self.client.get(original.json()["url"]).content, dirty)
        for ext in ("gif", "webp"):
            clean = small(ext.upper())
            self.assertEqual(preview(ext, clean), clean)

    def test_static_gif_trailing_bytes_are_removed_from_preview_only(self):
        out = BytesIO()
        Image.new("RGB", (24, 16), "gold").save(out, "GIF")
        gif = out.getvalue()
        self.assertEqual(gif[-1], 0x3B)
        dirty = gif + b"unexpected-trailing-data\x00;"
        response = self.client.post("/api/studio/upload", headers=self.admin,
                                    files={"file": ("preview.gif", dirty, "image/gif")})
        self.assertEqual(response.status_code, 201, response.text)
        cleaned = self.client.get(response.json()["url"]).content
        self.assertNotIn(b"unexpected-trailing-data", cleaned)
        with Image.open(BytesIO(cleaned)) as image:
            image.load()
            self.assertEqual(image.size, (24, 16))
        original = self.raw("original.gif", "image/gif", dirty, "image")
        self.assertEqual(self.client.get(original.json()["url"]).content, dirty)

    def test_cos_busy_registration_retries_same_object_and_ticket(self):
        self.use_cos()
        key = self.presign().json()["key"]
        def fail_fast(path):
            connection = connect(path)
            connection.execute("PRAGMA busy_timeout=0")
            return connection
        with closing(connect(self.settings.db)) as writer, patch("app.db.connect", fail_fast):
            writer.execute("BEGIN IMMEDIATE")
            result = self.complete(key)
            self.assertEqual(result.status_code, 503)
            self.assertIn("重试确认", result.json()["detail"])
            self.assertIn("Retry-After", result.headers)
            writer.rollback()
        self.assertEqual(self.media(), [])
        with patch("app.media.register_media", side_effect=sqlite3.OperationalError("database table is locked")):
            self.assertEqual(self.complete(key).status_code, 503)
        confirmed = self.complete(key)
        self.assertEqual(confirmed.status_code, 200)
        self.assertEqual(self.complete(key).json()["id"], confirmed.json()["id"])
        self.assertEqual(len(self.media()), 1)
        self.cos.delete_object.assert_not_called()

    def test_cos_confirm_missing_object_revokes_ticket(self):
        self.use_cos()
        class Missing(Exception):
            def get_status_code(self):
                return 404
        for operation in (self.cos.head_object, self.cos.get_object):
            key = self.presign().json()["key"]
            operation.side_effect = Missing()
            self.assertEqual(self.complete(key).status_code, 400)
            operation.side_effect = None
            self.assertEqual(self.complete(key).status_code, 400)
            self.cos.delete_object.assert_called_with(Bucket="sample-123", Key=key)
        self.assertEqual(self.media(), [])

    def test_cos_invalid_metadata_discarded_and_ticket_revoked(self):
        self.use_cos()
        for size, mime, code in [(0, "video/mp4", 400), (VIDEO_LIMIT + 1, "video/mp4", 400),
                                 (len(MP4) + 1, "video/mp4", 400), ("nan", "video/mp4", 400),
                                 (len(MP4), "image/svg+xml", 415)]:
            key = self.presign().json()["key"]
            self.cos.head_object.return_value = {"content-length": size, "content-type": mime}
            self.assertEqual(self.complete(key).status_code, code)
            self.cos.delete_object.assert_called_with(Bucket="sample-123", Key=key)
            self.assertEqual(self.complete(key).status_code, 400)
        self.assertEqual(self.cos.delete_object.call_count, 5)
        self.assertEqual(self.media(), [])

    def test_cos_connection_failures_can_retry_without_leaking_errors(self):
        self.use_cos()
        self.cos.get_presigned_url.side_effect = RuntimeError("confidential")
        failed = self.presign()
        self.assertEqual(failed.status_code, 502)
        self.assertNotIn("confidential", failed.text)
        self.cos.get_presigned_url.side_effect = None
        key = self.presign().json()["key"]
        self.cos.head_object.side_effect = RuntimeError("confidential")
        failed = self.complete(key)
        self.assertEqual(failed.status_code, 502)
        self.assertNotIn("confidential", failed.text)
        self.cos.delete_object.assert_not_called()
        self.cos.head_object.side_effect = None
        self.assertEqual(self.complete(key).status_code, 200)

    def test_failed_media_insert_cleans_local_and_cos_objects(self):
        with closing(connect(self.settings.db)) as db:
            db.execute("""CREATE TRIGGER reject_media BEFORE INSERT ON media_assets
                          BEGIN SELECT RAISE(ABORT, 'rejected'); END""")
        self.assertEqual(self.raw("cv.pdf", "application/pdf", b"%PDF-1.7", "pdf").status_code, 503)
        self.assertFalse(any(f.is_file() for f in self.settings.uploads.rglob("*")))
        self.use_cos()
        self.assertEqual(self.raw("sample.ogg", "audio/ogg", b"OggS", "audio").status_code, 503)
        self.cos.delete_object.assert_called_once_with(Bucket="sample-123", Key=self.cos.put_object.call_args.kwargs["Key"])
        key = self.presign().json()["key"]
        terminal = self.complete(key)
        self.assertEqual(terminal.status_code, 503)
        self.assertNotIn("Retry-After", terminal.headers)
        self.assertEqual(self.complete(key).status_code, 400)
        self.cos.delete_object.assert_called_with(Bucket="sample-123", Key=key)
        self.assertEqual(self.media(), [])
