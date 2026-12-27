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

from .config import Settings
from .db import initialize
from .media import FORMATS, CosMediaStorage, LocalMediaStorage
from .routes import auth, public, studio
from .security import RateLimiter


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
            await send(message)

        for length in Headers(scope=scope).getlist("content-length"):
            if not length.isdecimal() or len(length) > 12 or int(length) > MAX_BODY:
                await JSONResponse({"detail": "请求超过 10 MB"}, status_code=413)(scope, receive, respond)
                return
        await self.app(scope, read, respond)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.load()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.static_posts = initialize(settings)
        app.state.started = monotonic()
        yield

    api = FastAPI(
        title="云隙 · KUMOMA", lifespan=lifespan,
        docs_url=None if settings.production else "/api/docs",
        redoc_url=None, openapi_url=None if settings.production else "/api/openapi.json",
    )
    api.state.settings = settings
    api.state.media_storage = (
        CosMediaStorage(settings) if settings.media_storage == "cos" else LocalMediaStorage(settings.uploads)
    )
    api.state.login_limiter = RateLimiter()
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
            allow_headers=["Authorization", "Content-Type"],
        )
    for module in (public, auth, studio):
        api.include_router(module.router)
    # 部分 Windows 主机尚未注册 WebP，保证响应与实际入库格式一致。
    for ext, (mime, _, _) in FORMATS.items():
        mimetypes.add_type(mime, ext)
    api.mount("/uploads", StaticFiles(directory=settings.uploads, check_dir=False), name="uploads")
    return api


app = create_app()
