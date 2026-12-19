from dataclasses import dataclass
import logging
import os
from pathlib import Path
import secrets

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]


@dataclass(frozen=True)
class Settings:
    password: str
    secret: str
    db: Path
    uploads: Path
    origins: tuple[str, ...] = ()
    manifest: Path | None = None
    sources: Path | None = None
    production: bool = False
    site_url: str = ""
    webhook_url: str = ""

    @classmethod
    def load(cls) -> "Settings":
        env = {**dotenv_values(ROOT / ".env", encoding="utf-8-sig", interpolate=False), **os.environ}
        production = env.get("KUMOMA_ENV", "development").lower() == "production"
        password = env.get("KUMOMA_ADMIN_PASSWORD") or ""
        secret = env.get("KUMOMA_JWT_SECRET") or ""
        if production and (len(password) < 12 or len(secret.encode()) < 32 or password == secret):
            raise RuntimeError("生产环境需要独立的管理密码（至少 12 位）和签名密钥（至少 32 字节）。")
        if not password or not secret:
            logging.warning("开发配置不完整。未配置管理密码时禁用登录。请先运行 scripts/init_local.py，生产环境请配置独立密钥。")
        origins = tuple(s.strip() for s in (env.get("KUMOMA_CORS_ORIGINS") or "").split(",") if s.strip())
        if "*" in origins:
            raise ValueError("KUMOMA_CORS_ORIGINS 请填写完整来源，或留空使用同源代理。")
        manifest = env.get("KUMOMA_STATIC_MANIFEST")
        return cls(
            password=password,
            secret=secret or secrets.token_urlsafe(48),
            db=(ROOT / (env.get("KUMOMA_DB_PATH") or "data/kumoma.db")).resolve(),
            uploads=(ROOT / (env.get("KUMOMA_UPLOAD_DIR") or "uploads")).resolve(),
            origins=origins,
            manifest=(ROOT / manifest).resolve() if manifest else None,
            sources=ROOT.parent / "src/content/blog",
            production=production,
            site_url=(env.get("KUMOMA_SITE_URL") or "").strip(),
            webhook_url=(env.get("KUMOMA_WEBHOOK_URL") or "").strip(),
        )
