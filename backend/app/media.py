from datetime import UTC, datetime
from io import BytesIO
from pathlib import Path
import sqlite3
from uuid import uuid4

from fastapi import HTTPException, UploadFile
from PIL import Image

from .db import timestamp

MAX_SIZE = 8 * 1024 * 1024
FORMATS = {
    ".png": ("image/png", "PNG", (b"\x89PNG\r\n\x1a\n",)),
    ".jpg": ("image/jpeg", "JPEG", (b"\xff\xd8\xff",)),
    ".webp": ("image/webp", "WEBP", (b"RIFF",)),
    ".gif": ("image/gif", "GIF", (b"GIF87a", b"GIF89a")),
}


def validate(file: UploadFile) -> tuple[bytes, str]:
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
    except (OSError, SyntaxError, ValueError, EOFError, Image.DecompressionBombError):
        raise HTTPException(415, "无法读取图片，请检查文件是否完整") from None
    return data, ext


def save_upload(file: UploadFile, root: Path, conn: sqlite3.Connection) -> dict:
    data, ext = validate(file)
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
            return dict(conn.execute("""
                INSERT INTO media_assets(filename,url,mime_type,size_bytes,created_at)
                VALUES (?,?,?,?,?) RETURNING *
            """, (name, url, file.content_type, len(data), timestamp())).fetchone())
    except Exception:
        path.unlink(missing_ok=True)
        raise


def remove_file(root: Path, url: str) -> None:
    path = (root / url.removeprefix("/uploads/")).resolve()
    if not path.is_relative_to(root.resolve()) or path.suffix not in FORMATS:
        raise HTTPException(400, "图床路径无效")
    path.unlink(missing_ok=True)
