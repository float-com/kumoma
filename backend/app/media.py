from dataclasses import dataclass, field
from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
import re
import sqlite3
from threading import BoundedSemaphore, Lock
from time import monotonic
from typing import Protocol
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps

from .config import Settings
from .db import timestamp

MAX_SIZE = 8 * 1024 * 1024
# 控制小服务器同时展开的大图数量。
_processing = BoundedSemaphore(2)
FORMATS = {
    ".png": ("image/png", "PNG", (b"\x89PNG\r\n\x1a\n",)),
    ".jpg": ("image/jpeg", "JPEG", (b"\xff\xd8\xff",)),
    ".webp": ("image/webp", "WEBP", (b"RIFF",)),
    ".gif": ("image/gif", "GIF", (b"GIF87a", b"GIF89a")),
}

# 旧图片接口仍只认 FORMATS。受控附件单独校验，首项是存储和响应使用的规范 MIME。
FILE_TYPES = {
    ".pdf": ("pdf", ("application/pdf",), (b"%PDF-",)),
    ".mp3": ("audio", ("audio/mpeg", "audio/mp3"), (b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2")),
    ".m4a": ("audio", ("audio/mp4", "audio/x-m4a", "audio/m4a"), (b"ftyp",)),
    ".wav": ("audio", ("audio/wav", "audio/x-wav", "audio/wave"), (b"RIFF",)),
    ".ogg": ("audio", ("audio/ogg", "application/ogg"), (b"OggS",)),
    ".mp4": ("video", ("video/mp4",), (b"ftyp",)),
    ".webm": ("video", ("video/webm",), (b"\x1a\x45\xdf\xa3",)),
}
MEDIA_TYPES = {ext: spec[0] for ext, spec in FORMATS.items()}
MEDIA_TYPES.update({ext: spec[1][0] for ext, spec in FILE_TYPES.items()})
FILE_LIMIT = 10 * 1024**2
VIDEO_LIMIT = 30 * 1024**2
VIDEO_TTL = 300
VIDEO_CAPACITY = 256


def _image_extension(filename: str, content_type: str | None) -> str:
    ext = Path(filename).suffix.lower()
    if ext == ".jpeg":
        ext = ".jpg"
    if ext not in FORMATS or content_type != FORMATS[ext][0]:
        raise HTTPException(415, "仅支持扩展名与媒体类型一致的 PNG、JPEG、WebP、GIF")
    return ext


def file_extension(filename: str, content_type: str, kind: str | None) -> str:
    if (not filename or len(filename) > 255 or filename.strip() != filename
            or re.search(r'[/\\:\x00-\x1f\x7f]', filename)):
        raise HTTPException(422, "文件名无效")
    if kind == "image":
        return _image_extension(filename, content_type)
    ext = Path(filename).suffix.lower()
    spec = FILE_TYPES.get(ext)
    if not spec or (kind is not None and kind != spec[0]) or content_type not in spec[1]:
        raise HTTPException(415, "文件扩展名、媒体类型或用途不匹配")
    return ext


def optimize(image: Image.Image, data: bytes, ext: str) -> tuple[bytes, str]:
    # 动画逐字节保留，不将首帧误当成静态图重编码。
    if getattr(image, "is_animated", False):
        return data, ext
    if (ext in (".webp", ".gif") and max(image.size) <= 2048 and not image.info.get("exif")
            and not image.info.get("xmp") and not image.info.get("comment")):
        return data, ext

    ImageOps.exif_transpose(image, in_place=True)
    alpha = image.has_transparency_data
    if image.mode.startswith("I;16") or image.mode == "I":
        # 直接转 RGB 会截断高于 255 的灰度。按完整量程取整，原图仍可用于无损 PNG 回退。
        gray = image.convert("I")
        scaled = gray.point(lambda value: (value + 128) / 257).convert("L")
        if alpha:
            # tRNS 指定的透明值要在量化前精确匹配，避免相邻灰阶也消失。
            opacity = [255] * 65536
            opacity[image.info["transparency"]] = 0
            scaled.putalpha(gray.point(opacity, "L"))
        pixels = scaled.convert("RGBA" if alpha else "RGB")
    else:
        pixels = image.convert("RGBA" if alpha else "RGB")
    pixels.info.clear()
    pixels.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
    candidate = BytesIO()
    pixels.save(candidate, "WEBP", quality=84, method=6)
    if candidate.tell() < len(data) or ext == ".webp":
        return candidate.getvalue(), ".webp"

    # 即使回退到原格式也只保存干净的像素，禁止把带定位或设备信息的原始字节写入图床。
    fallback = BytesIO()
    if ext == ".jpg":
        pixels.save(fallback, "JPEG", quality=92, optimize=True)
    elif ext == ".png" and image.size == pixels.size:
        # 1 位图、调色板及灰度小图保留原色深，避免展开为 RGB 反而增加体积。
        transparency = image.info.get("transparency")
        image.info.clear()
        image.save(fallback, "PNG", optimize=True, transparency=transparency)
    else:
        pixels.save(fallback, FORMATS[ext][1], optimize=True)
    return fallback.getvalue(), ext


def _checked_image(data: bytes, ext: str, *, original: bool) -> tuple[bytes, str]:
    _, fmt, headers = FORMATS[ext]
    if not data.startswith(headers) or (fmt == "WEBP" and data[8:12] != b"WEBP"):
        raise HTTPException(415, "图片文件头与格式不符")
    try:
        with Image.open(BytesIO(data), formats=[fmt]) as image:
            if image.width * image.height > 32_000_000:
                raise HTTPException(413, "图片分辨率超过 3200 万像素")
            image.verify()
        # verify 不会解码所有格式，额外解码首帧以拒绝伪造文件头或截断的图片。
        with Image.open(BytesIO(data), formats=[fmt]) as image:
            image.load()
            # 仅明确选择下载原件时保留全部字节（含 EXIF 等元数据）。图床预览仍按原逻辑优化。
            return (data, ext) if original else optimize(image, data, ext)
    except Image.DecompressionBombError:
        raise HTTPException(413, "图片分辨率超过 3200 万像素") from None
    except (OSError, SyntaxError, ValueError, EOFError):
        raise HTTPException(415, "无法读取图片，请检查文件是否完整") from None


def validate(file: UploadFile) -> tuple[bytes, str, int]:
    ext = _image_extension(file.filename or "", file.content_type)
    data = file.file.read(MAX_SIZE + 1)
    if len(data) > MAX_SIZE:
        raise HTTPException(413, "图片不能超过 8 MB")
    output, saved_ext = _checked_image(data, ext, original=False)
    return output, saved_ext, len(data)


class MediaStorage(Protocol):
    def save(self, key: str, data: bytes, content_type: str, *, attachment: bool = False) -> str: ...
    def delete(self, url: str) -> None: ...


def checked_key(url: str, base: str) -> str:
    # 仅接受本站生成的年月及 UUID，不解码外来路径或接受相似域名。
    key = url.removeprefix(base)
    if (not url.startswith(base) or not re.fullmatch(r"[0-9]{4}(?:0[1-9]|1[0-2])/[a-f0-9]{32}\.[a-z0-9]+", key)
            or Path(key).suffix not in MEDIA_TYPES):
        raise HTTPException(400, "图床路径无效")
    return key


class LocalMediaStorage:
    base = "/uploads/"

    def __init__(self, root: Path):
        self.root = root.resolve()

    def _path(self, url: str) -> Path:
        path = self.root / checked_key(url, self.base)
        if not path.resolve().is_relative_to(self.root) or path.is_symlink():
            raise HTTPException(400, "图床路径无效")
        return path

    def save(self, key: str, data: bytes, content_type: str, *, attachment: bool = False) -> str:
        url = self.base + key
        path = self._path(url)
        path.parent.mkdir(parents=True, exist_ok=True)
        stream = path.open("xb")
        try:
            with stream:
                stream.write(data)
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return url

    def delete(self, url: str) -> None:
        self._path(url).unlink(missing_ok=True)


@dataclass(slots=True)
class VideoTicket:
    key: str
    filename: str
    expected_content_type: str
    max_bytes: int
    expires_at: float
    public_url: str
    completed: bool = False
    lock: Lock = field(default_factory=Lock)


class CosMediaStorage:
    def __init__(self, settings: Settings, client=None):
        self.settings = settings
        self.local = LocalMediaStorage(settings.uploads)
        self.base = f"{settings.cos_cdn_base}/{settings.cos_prefix}/"
        self._client = client
        self._client_lock = Lock()
        self._tickets: dict[str, VideoTicket] = {}
        self._tickets_lock = Lock()

    @property
    def client(self):
        with self._client_lock:
            if self._client is None:
                self._client = self._create_client()
            return self._client

    def _create_client(self):
        try:
            from qcloud_cos import CosConfig, CosS3Client
        except ImportError:
            raise HTTPException(503, "COS 存储未安装，请运行 pip install cos-python-sdk-v5") from None
        return CosS3Client(CosConfig(
            Region=self.settings.cos_region, SecretId=self.settings.cos_secret_id,
            SecretKey=self.settings.cos_secret_key, Scheme="https", Timeout=10,
        ))

    def save(self, key: str, data: bytes, content_type: str, *, attachment: bool = False) -> str:
        url = self.base + key
        checked_key(url, self.base)
        client = self.client
        try:
            # 跨域时浏览器可能忽略 <a download>。固定 ASCII 文件名，原始名称不写进响应头。
            options = {}
            if content_type == "application/pdf":
                options["ContentDisposition"] = 'attachment; filename="resume.pdf"'
            elif content_type.startswith("audio/"):
                options["ContentDisposition"] = f'attachment; filename="audio{Path(key).suffix}"'
            elif attachment and content_type.startswith("image/"):
                options["ContentDisposition"] = f'attachment; filename="image{Path(key).suffix}"'
            client.put_object(Bucket=self.settings.cos_bucket, Key=f"{self.settings.cos_prefix}/{key}",
                              Body=data, ContentType=content_type, **options)
        except Exception:
            raise HTTPException(502, "COS 文件上传失败，请检查存储配置和网络") from None
        return url

    def delete(self, url: str) -> None:
        # 切换后原有本地图片仍可访问和删除。
        if url.startswith(self.local.base):
            self.local.delete(url)
            return
        key = checked_key(url, self.base)
        client = self.client
        try:
            client.delete_object(Bucket=self.settings.cos_bucket, Key=f"{self.settings.cos_prefix}/{key}")
        except Exception:
            raise HTTPException(502, "COS 文件删除失败，请稍后重试") from None

    def _expire(self) -> None:
        now = monotonic()
        for key in [k for k, ticket in self._tickets.items() if ticket.expires_at <= now]:
            del self._tickets[key]

    def presign(self, filename: str, mime: str, size: int) -> dict:
        ext = file_extension(filename, mime, "video")
        if not 1 <= size <= VIDEO_LIMIT:
            raise HTTPException(413, "单视频不能超过 30 MB")
        relative = f"{datetime.now(UTC):%Y%m}/{uuid4().hex}{ext}"
        public_url = self.base + relative
        key = self.settings.cos_prefix + "/" + checked_key(public_url, self.base)
        client = self.client
        # 签名、确认共用单 worker 内的短时票据。满额时不挤掉正在上传的有效票据。
        with self._tickets_lock:
            self._expire()
            if len(self._tickets) >= VIDEO_CAPACITY:
                raise HTTPException(429, "待确认视频较多，请稍后再试")
            ticket = VideoTicket(key, filename, mime, size, monotonic() + VIDEO_TTL, public_url)
            self._tickets[key] = ticket
        try:
            url = client.get_presigned_url(
                Bucket=self.settings.cos_bucket, Key=key, Method="PUT", Expired=VIDEO_TTL, SignHost=True,
                Headers={"Content-Type": mime, "Content-Length": str(size)},
            )
            target = urlsplit(url)
            if target.scheme != "https" or not target.hostname or target.username is not None:
                raise ValueError("无效的上传地址")
        except Exception:
            with self._tickets_lock:
                self._tickets.pop(key, None)
            raise HTTPException(502, "COS 视频签名失败，请检查存储配置") from None
        return {"mode": "cos", "upload_url": url, "key": key, "public_url": public_url,
                "content_type": mime, "expires_in": VIDEO_TTL}

    def _ticket(self, key: str) -> VideoTicket:
        with self._tickets_lock:
            self._expire()
            ticket = self._tickets.get(key)
            if not ticket:
                raise HTTPException(400, "上传凭据无效或已过期，请重新上传")
            return ticket

    def _discard(self, ticket: VideoTicket) -> None:
        with self._tickets_lock:
            self._tickets.pop(ticket.key, None)
        self.delete(ticket.public_url)

    def complete(self, key: str, filename: str, mime: str, conn: sqlite3.Connection) -> dict:
        ticket = self._ticket(key)
        if filename != ticket.filename or mime != ticket.expected_content_type:
            raise HTTPException(400, "确认信息与签发时不符")
        # 只串行化同一对象的重复确认；等待 HEAD 时不占用 SQLite 写锁。
        with ticket.lock:
            self._ticket(key)  # 前一次确认可能已清理违规对象，或等待期间已过期。
            if ticket.completed:
                row = conn.execute("SELECT * FROM media_assets WHERE url=?", (ticket.public_url,)).fetchone()
                if row is None:
                    raise HTTPException(409, "视频记录已删除，请重新上传")
                return dict(row)
            client = self.client
            try:
                result = client.head_object(Bucket=self.settings.cos_bucket, Key=ticket.key)
                headers = {k.lower().replace("-", ""): str(v) for k, v in result.items()}
            except Exception:
                raise HTTPException(502, "无法确认 COS 对象，请确认视频上传完成后重试") from None
            length = headers.get("contentlength", "")
            if not re.fullmatch(r"[1-9][0-9]{0,7}", length) or int(length) != ticket.max_bytes:
                self._discard(ticket)
                raise HTTPException(400, "云端视频大小与签发时不符")
            if headers.get("contenttype", "").lower() != ticket.expected_content_type:
                self._discard(ticket)
                raise HTTPException(415, "云端视频媒体类型不匹配")
            try:
                record = register_media(conn, filename, ticket.public_url, mime, int(length))
            except sqlite3.Error:
                self._discard(ticket)
                raise HTTPException(503, "视频清单保存失败，请重新上传") from None
            ticket.completed = True
            return record


def register_media(conn: sqlite3.Connection, name: str, url: str, mime: str, size: int) -> dict:
    with conn:
        return dict(conn.execute("""
            INSERT INTO media_assets(filename,url,mime_type,size_bytes,created_at)
            VALUES (?,?,?,?,?) RETURNING *
        """, (name, url, mime, size, timestamp())).fetchone())


def _save(data: bytes, ext: str, storage: MediaStorage, conn: sqlite3.Connection,
          filename: str | None = None) -> dict:
    name = uuid4().hex + ext
    mime = MEDIA_TYPES[ext]
    url = storage.save(f"{datetime.now(UTC):%Y%m}/{name}", data, mime, attachment=filename is not None)
    try:
        return register_media(conn, filename or name, url, mime, len(data))
    except Exception:
        storage.delete(url)
        raise


def save_file(filename: str, content_type: str, kind: str | None, data: bytes,
              storage: MediaStorage, conn: sqlite3.Connection) -> dict:
    ext = file_extension(filename, content_type, kind)
    if len(data) > FILE_LIMIT:
        raise HTTPException(413, "文件不能超过 10 MB")
    if kind == "image":
        with _processing:
            data, ext = _checked_image(data, ext, original=True)
        return _save(data, ext, storage, conn, filename)
    media_kind, _, signatures = FILE_TYPES[ext]
    if media_kind == "video" and not isinstance(storage, LocalMediaStorage):
        raise HTTPException(400, "COS 模式请使用视频直传")
    offset = 4 if ext in {".mp4", ".m4a"} else 0
    if not data.startswith(signatures, offset) or (ext == ".wav" and data[8:12] != b"WAVE"):
        raise HTTPException(415, "文件头与声明的格式不符")
    return _save(data, ext, storage, conn, filename)


def save_upload(file: UploadFile, storage: MediaStorage, conn: sqlite3.Connection) -> dict:
    with _processing:
        data, ext, original_size = validate(file)
    record = _save(data, ext, storage, conn)
    return {
        **record, "original_size_bytes": original_size,
        "saved_percent": max(0, round(100 * (original_size - len(data)) / original_size, 1)),
    }
