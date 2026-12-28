import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request

from ..auth import ScryptBusy, require_admin, token, verify_password
from ..models import Login
from ..security import ip_hash

router = APIRouter(prefix="/api/auth", tags=["工坊验证"])


@router.post("/login")
async def login(body: Login, request: Request):
    settings = request.app.state.settings
    if not settings.password:
        raise HTTPException(503, "工坊尚未配置管理密码")
    key = ("login", ip_hash(request))
    limiter = request.app.state.login_limiter
    attempt = limiter.take(key, 5)
    slots = request.app.state.login_slots
    try:
        # 先在事件循环排队，再交给独立于 FastAPI 同步路由线程池的执行器。
        await asyncio.wait_for(slots.acquire(), 0.25)
        try:
            correct = await asyncio.to_thread(verify_password, body.password, settings.password)
        finally:
            slots.release()
    except (ScryptBusy, TimeoutError):
        limiter.refund(key, attempt)
        raise HTTPException(503, "验证繁忙，请稍后重试", headers={"Retry-After": "1"}) from None
    if not correct:
        raise HTTPException(401, "工坊密钥不正确")
    limiter.clear(key)
    return token(settings.secret)


@router.get("/me", dependencies=[Depends(require_admin)])
def profile():
    return {"role": "admin"}
