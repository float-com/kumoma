from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
import sqlite3
from threading import BoundedSemaphore
from uuid import uuid4

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps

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
    if ext in (".webp", ".gif") and max(image.size) <= 2048 and not image.getexif():
        return data, ext

    ImageOps.exif_transpose(image, in_place=True)
    alpha = image.has_transparency_data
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


def save_upload(file: UploadFile, root: Path, conn: sqlite3.Connection) -> dict:
    with _processing:
        data, ext, original_size = validate(file)
    folder = datetime.now(UTC).strftime("%Y%m")
    name = uuid4().hex + ext
    path = root / folder / name
    url = f"/uploads/{folder}/{name}"
    path.parent.mkdir(parents=True, exist_ok=True)
    stream = path.open("xb")
    try:
        with stream:
            stream.write(data)
        with conn:
            record = dict(conn.execute("""
                INSERT INTO media_assets(filename,url,mime_type,size_bytes,created_at)
                VALUES (?,?,?,?,?) RETURNING *
            """, (name, url, FORMATS[ext][0], len(data), timestamp())).fetchone())
        return {
            **record, "original_size_bytes": original_size,
            "saved_percent": max(0, round(100 * (original_size - len(data)) / original_size, 1)),
        }
    except Exception:
        path.unlink(missing_ok=True)
        raise


def remove_file(root: Path, url: str) -> None:
    path = (root / url.removeprefix("/uploads/")).resolve()
    if not path.is_relative_to(root.resolve()) or path.suffix not in FORMATS:
        raise HTTPException(400, "图床路径无效")
    path.unlink(missing_ok=True)
