from fastapi import APIRouter, Depends, HTTPException, Request

from ..auth import require_admin, token, verify_password
from ..models import Login
from ..security import ip_hash

router = APIRouter(prefix="/api/auth", tags=["工坊验证"])


@router.post("/login")
def login(body: Login, request: Request):
    settings = request.app.state.settings
    key = ("login", ip_hash(request))
    limiter = request.app.state.limiter
    limiter.take(key, 5)
    if not settings.password:
        raise HTTPException(503, "工坊尚未配置管理密码")
    if not verify_password(body.password, settings.password):
        raise HTTPException(401, "工坊密钥不正确")
    limiter.clear(key)
    return token(settings.secret)


@router.get("/me", dependencies=[Depends(require_admin)])
def profile():
    return {"role": "admin"}
