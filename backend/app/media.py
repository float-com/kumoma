from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
import re
import sqlite3
from threading import BoundedSemaphore, Lock
from typing import Protocol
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


def validate(file: UploadFile) -> tuple[bytes, str, int]:
    ext = Path(file.filename or "").suffix.lower()
    if ext == ".jpeg":
        ext = ".jpg"
    if ext not in FORMATS or file.content_type != FORMATS[ext][0]:
        raise HTTPException(415, "仅支持扩展名与媒体类型一致的 PNG、JPEG、WebP、GIF")
    data = file.file.read(MAX_SIZE + 1)
    if len(data) > MAX_SIZE:
        raise HTTPException(413, "图片不能超过 8 MB")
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
            output, saved_ext = optimize(image, data, ext)
            return output, saved_ext, len(data)
    except Image.DecompressionBombError:
        raise HTTPException(413, "图片分辨率超过 3200 万像素") from None
    except (OSError, SyntaxError, ValueError, EOFError):
        raise HTTPException(415, "无法读取图片，请检查文件是否完整") from None


class MediaStorage(Protocol):
    def save(self, key: str, data: bytes, content_type: str) -> str: ...
    def delete(self, url: str) -> None: ...


def checked_key(url: str, base: str) -> str:
    # 仅接受本站生成的年月及 UUID，不解码外来路径或接受相似域名。
    key = url.removeprefix(base)
    if (not url.startswith(base) or not re.fullmatch(r"[0-9]{6}/[a-f0-9]{32}\.[a-z]+", key)
            or Path(key).suffix not in FORMATS):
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

    def save(self, key: str, data: bytes, content_type: str) -> str:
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


class CosMediaStorage:
    def __init__(self, settings: Settings, client=None):
        self.settings = settings
        self.local = LocalMediaStorage(settings.uploads)
        self.base = f"{settings.cos_cdn_base}/{settings.cos_prefix}/"
        self._client = client
        self._client_lock = Lock()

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

    def save(self, key: str, data: bytes, content_type: str) -> str:
        url = self.base + key
        checked_key(url, self.base)
        client = self.client
        try:
            client.put_object(Bucket=self.settings.cos_bucket, Key=f"{self.settings.cos_prefix}/{key}",
                              Body=data, ContentType=content_type)
        except Exception:
            raise HTTPException(502, "COS 图片上传失败，请检查图床配置和网络") from None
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
            raise HTTPException(502, "COS 图片删除失败，请稍后重试") from None


def save_upload(file: UploadFile, storage: MediaStorage, conn: sqlite3.Connection) -> dict:
    with _processing:
        data, ext, original_size = validate(file)
    folder = datetime.now(UTC).strftime("%Y%m")
    name = uuid4().hex + ext
    mime = FORMATS[ext][0]
    url = storage.save(f"{folder}/{name}", data, mime)
    try:
        with conn:
            record = dict(conn.execute("""
                INSERT INTO media_assets(filename,url,mime_type,size_bytes,created_at)
                VALUES (?,?,?,?,?) RETURNING *
            """, (name, url, mime, len(data), timestamp())).fetchone())
    except Exception:
        storage.delete(url)
        raise
    return {
        **record, "original_size_bytes": original_size,
        "saved_percent": max(0, round(100 * (original_size - len(data)) / original_size, 1)),
    }
