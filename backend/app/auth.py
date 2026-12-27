from datetime import UTC, datetime, timedelta
import hashlib
import hmac
import secrets
from threading import BoundedSemaphore
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt

TTL = 8 * 3600
bearer = HTTPBearer(auto_error=False)
_derivations = BoundedSemaphore(2)


class ScryptBusy(RuntimeError):
    pass


def _derive(password: str, salt: bytes) -> bytes:
    if not _derivations.acquire(timeout=0.25):
        raise ScryptBusy
    try:
        return hashlib.scrypt(
            password.encode(), salt=salt, n=2**15, r=8, p=1,
            dklen=32, maxmem=64 * 1024 * 1024,
        )
    finally:
        _derivations.release()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return "scrypt$" + salt.hex() + "$" + _derive(password, salt).hex()


def verify_password(password: str, configured: str) -> bool:
    if not configured:
        return False
    if configured.startswith("scrypt$"):
        try:
            _, salt, expected = configured.split("$")
            actual = _derive(password, bytes.fromhex(salt))
            return hmac.compare_digest(actual, bytes.fromhex(expected))
        except ValueError:
            return False
    return hmac.compare_digest(password.encode(), configured.encode())


def token(secret: str) -> dict:
    now = datetime.now(UTC)
    claims = {"sub": "admin", "iss": "kumoma", "aud": "studio", "iat": now, "exp": now + timedelta(seconds=TTL)}
    return {
        "access_token": jwt.encode(claims, secret, algorithm="HS256"),
        "token_type": "bearer", "expires_in": TTL,
    }


def require_admin(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
):
    error = HTTPException(401, "请重新验证工坊密钥", headers={"WWW-Authenticate": "Bearer"})
    if not credentials:
        raise error
    try:
        claims = jwt.decode(
            credentials.credentials, request.app.state.settings.secret,
            algorithms=["HS256"], audience="studio", issuer="kumoma",
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
        )
    except jwt.InvalidTokenError:
        raise error from None
    if claims["sub"] != "admin":
        raise error
