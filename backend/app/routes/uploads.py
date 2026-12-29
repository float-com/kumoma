"""管理员附件上传与短视频直传。原有图片端点仍使用独立的优化流程。"""
import sqlite3
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from ..auth import require_admin
from ..db import DB
from ..media import FILE_LIMIT, VIDEO_LIMIT, CosMediaStorage, file_extension, save_file


router = APIRouter(prefix="/api/studio", dependencies=[Depends(require_admin)], tags=["附件上传"])


class Video(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    filename: str = Field(min_length=1, max_length=255)
    content_type: Literal["video/mp4", "video/webm"]


class Presign(Video):
    size_bytes: int = Field(ge=1, le=VIDEO_LIMIT)


class Complete(Video):
    key: str = Field(min_length=1, max_length=1024)


@router.post("/upload/file", status_code=201)
async def upload_file(request: Request, conn: DB, kind: Literal["pdf", "audio", "video", "image"] | None = None,
                      filename: str | None = Query(None, min_length=1, max_length=255)):
    mime = request.headers.get("content-type", "")
    if mime.partition(";")[0].strip().lower() == "multipart/form-data":
        async with request.form(max_files=1, max_fields=1, max_part_size=1024) as form:
            file = form.get("file")
            if not isinstance(file, UploadFile) or set(form) - {"kind", "file"}:
                raise HTTPException(422, "请提交单个文件")
            if filename is not None and filename != file.filename:
                raise HTTPException(422, "提交的文件名不一致")
            if kind is not None and "kind" in form and form["kind"] != kind:
                raise HTTPException(422, "提交的文件用途不一致")
            filename, mime = file.filename or "", file.content_type or ""
            kind = form.get("kind", kind)
            data = await file.read(FILE_LIMIT + 1)
    else:
        # 浏览器直接发送 File 时没有 multipart 开销，恰好 10 MiB 也能通过原有整包上限。
        if not filename:
            raise HTTPException(422, "请提供文件名")
        data = await request.body()
    try:
        return await run_in_threadpool(save_file, filename, mime, kind, data, request.app.state.media_storage, conn)
    except (OSError, sqlite3.Error):
        raise HTTPException(503, "文件保存失败，请稍后重试") from None


@router.post("/media/presign")
def presign(body: Presign, request: Request):
    storage = request.app.state.media_storage
    if not isinstance(storage, CosMediaStorage):
        file_extension(body.filename, body.content_type, "video")
        return {"mode": "local", "max_bytes": FILE_LIMIT}
    return storage.presign(body.filename, body.content_type, body.size_bytes)


@router.post("/media/complete")
def complete(body: Complete, request: Request, conn: DB):
    storage = request.app.state.media_storage
    if not isinstance(storage, CosMediaStorage):
        raise HTTPException(400, "本地存储不支持 COS 上传确认")
    return storage.complete(body.key, body.filename, body.content_type, conn)
