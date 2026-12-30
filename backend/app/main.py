import asyncio
from contextlib import asynccontextmanager
import mimetypes
from time import monotonic

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .auth import verify_bearer
from .config import Settings
from .db import initialize
from .media import MEDIA_TYPES, CosMediaStorage, LocalMediaStorage
from .routes import auth, public, studio, uploads
from .security import RateLimiter
from .static_posts import work_titles


MAX_BODY = 10 * 1024**2


class RequestLimits:
    """在实际读取处计数，避免缓存第二份请求体。断开连接等非数据消息原样透传。"""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        consumed = 0

        async def read() -> Message:
            nonlocal consumed
            message = await receive()
            if message["type"] == "http.request":
                consumed += len(message.get("body", b""))
                if consumed > MAX_BODY:
                    # 由内层异常处理器生成 413，multipart 解析器也能正常释放临时文件。
                    raise HTTPException(413, "请求超过 10 MB")
            return message

        async def respond(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Content-Type-Options"] = "nosniff"
                if scope["path"].startswith("/api/"):
                    headers["Cache-Control"] = "no-store"
                elif scope["path"].startswith("/uploads/"):
                    headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
                    if scope["path"].lower().endswith(".pdf"):
                        headers["Content-Disposition"] = "attachment"
            await send(message)

        headers = Headers(scope=scope)
        # 路由依赖执行时 FastAPI 已经解析 JSON 或创建上传临时文件，必须先在这里鉴权。
        if scope["path"].startswith("/api/studio/") and scope["method"] != "OPTIONS":
            try:
                verify_bearer(headers.get("authorization"), scope["app"].state.settings.secret)
            except HTTPException as error:
                response = JSONResponse({"detail": error.detail}, status_code=error.status_code, headers=error.headers)
                await response(scope, receive, respond)
                return
            scope.setdefault("state", {})["studio_verified"] = True
        for length in headers.getlist("content-length"):
            if not length.isdecimal() or len(length) > 12 or int(length) > MAX_BODY:
                await JSONResponse({"detail": "请求超过 10 MB"}, status_code=413)(scope, receive, respond)
                return
        await self.app(scope, read, respond)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.load()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # 发布账号可能读不到服务账号的 .env。按最终配置预检 SDK，避免上线后才发现上传失败。
        if settings.production and settings.media_storage == "cos":
            try:
                _ = app.state.media_storage.client
            except HTTPException as error:
                raise RuntimeError(error.detail) from None
        app.state.static_posts = initialize(settings)
        app.state.work_titles = work_titles(settings)
        app.state.started = monotonic()
        yield

    api = FastAPI(
        title="云隙 · KUMOMA", lifespan=lifespan,
        docs_url=None if settings.production else "/api/docs",
        redoc_url=None, openapi_url=None if settings.production else "/api/openapi.json",
    )
    api.state.settings = settings
    api.state.media_storage = (
        CosMediaStorage(settings) if settings.media_storage == "cos"
        else LocalMediaStorage(settings.uploads, settings.site_url)
    )
    api.state.login_limiter = RateLimiter()
    api.state.login_slots = asyncio.Semaphore(2)
    api.state.limiter = RateLimiter()
    api.state.view_limits = RateLimiter(capacity=16384)

    @api.exception_handler(RequestValidationError)
    async def validation_error(_: Request, error: RequestValidationError):
        # 避免在错误响应中回显密码、正文或上传数据。
        first = error.errors()[0]
        field = ".".join(str(part) for part in first["loc"][1:]) or "请求正文"
        message = first["msg"]
        if message.startswith("Value error, "):
            message = message.removeprefix("Value error, ")
        else:
            message = f"{field} 的格式或长度不符合要求"
        return JSONResponse({"detail": message}, status_code=422)

    api.add_middleware(RequestLimits)
    if settings.origins:
        api.add_middleware(
            CORSMiddleware, allow_origins=list(settings.origins),
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-Delete-Token", "X-Like-Visitor"],
            expose_headers=["X-Total-Count", "Content-Disposition", "Retry-After"],
        )
    for module in (public, auth, studio, uploads):
        api.include_router(module.router)
    # 部分 Windows 主机的媒体关联不完整，统一使用后端允许的 MIME 类型。
    for ext, mime in MEDIA_TYPES.items():
        mimetypes.add_type(mime, ext)
    api.mount("/uploads", StaticFiles(directory=settings.uploads, check_dir=False), name="uploads")
    return api


app = create_app()
