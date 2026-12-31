from dataclasses import dataclass, field
import logging
import os
from pathlib import Path
import re
import secrets
from typing import Literal
from urllib.parse import urlsplit

from dotenv import dotenv_values

from .auth import valid_password_hash

ROOT = Path(__file__).resolve().parents[1]


def site_origin_url(value: str) -> str:
    """校验站点根地址；配置和 RSS 共用同一规则。"""
    try:
        parsed = urlsplit(value)
        if (parsed.scheme in {"http", "https"} and parsed.hostname and parsed.port != 0
                and parsed.path in ("", "/") and not re.search(r"[\s\x00-\x1f\x7f?#]", value)
                and re.fullmatch(r"(?:[a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\])(?::[0-9]+)?", parsed.netloc)
                and (":" in parsed.hostname or (
                    len(parsed.hostname) <= 253
                    and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label)
                            for label in parsed.hostname.split("."))
                ))):
            return f"{parsed.scheme}://{parsed.netloc}"
    except ValueError:
        pass
    raise ValueError("KUMOMA_SITE_URL 必须是 HTTP(S) 站点根地址，不含凭据、路径或查询串")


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
    media_storage: str = "local"
    cos_bucket: str = ""
    cos_region: str = ""
    cos_secret_id: str = field(default="", repr=False)
    cos_secret_key: str = field(default="", repr=False)
    cos_cdn_base: str = ""
    cos_prefix: str = "blog"
    metrics_enabled: bool = True
    visitor_secret: str = field(default="", repr=False)
    mode: Literal["demo", "personal"] = "demo"

    @property
    def visitor_key(self) -> str:
        # 老站沿用原来的签名材料，避免升级使已发出的撤回凭证失效。
        return self.visitor_secret or self.secret

    def __post_init__(self):
        if self.mode not in {"demo", "personal"}:
            raise ValueError("KUMOMA_MODE 仅支持 demo 或 personal")
        if self.site_url:
            site_origin_url(self.site_url)
        if self.media_storage not in {"local", "cos"}:
            raise ValueError("KUMOMA_MEDIA_STORAGE 仅支持 local 或 cos")
        if self.media_storage != "cos":
            return
        for name in ("cos_bucket", "cos_region", "cos_secret_id", "cos_secret_key", "cos_cdn_base"):
            if not getattr(self, name).strip():
                raise ValueError(f"使用 COS 需要配置 KUMOMA_{name.upper()}")
        if not all(re.fullmatch(r"[a-zA-Z0-9-]+", s) for s in (self.cos_bucket, self.cos_region)):
            raise ValueError("请检查 KUMOMA_COS_BUCKET 和 KUMOMA_COS_REGION")
        cdn = urlsplit(self.cos_cdn_base)
        # 强制解析端口；urlsplit 本身会接受非数字和超范围端口。
        if cdn.netloc.endswith(":") or cdn.port == 0:
            raise ValueError("请检查 KUMOMA_COS_CDN_BASE 的端口")
        if (not self.cos_cdn_base.startswith("https://") or not cdn.hostname
                or cdn.username is not None or cdn.path or cdn.query or cdn.fragment
                or not re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)*", cdn.hostname)
                or re.search(r"[\s\\?#]", self.cos_cdn_base)):
            raise ValueError("KUMOMA_COS_CDN_BASE 必须为 HTTPS 域名，不含路径或尾斜杠")
        if not re.fullmatch(r"[\w-]+(?:/[\w-]+)*", self.cos_prefix):
            raise ValueError("KUMOMA_COS_PREFIX 请使用相对目录名，不能包含空段或路径穿越")

    @classmethod
    def load(cls) -> "Settings":
        env = {**dotenv_values(ROOT / ".env", encoding="utf-8-sig", interpolate=False), **os.environ}
        production = (env.get("KUMOMA_ENV") or "development").strip().lower() == "production"
        password = env.get("KUMOMA_ADMIN_PASSWORD") or ""
        secret = env.get("KUMOMA_JWT_SECRET") or ""
        visitor_secret = (env.get("KUMOMA_VISITOR_SECRET") or "").strip()
        site_url = (env.get("KUMOMA_SITE_URL") or "").strip()
        if production:
            if not valid_password_hash(password):
                raise RuntimeError("生产环境 KUMOMA_ADMIN_PASSWORD 请用 python scripts/hash_password.py 生成。")
            if len(secret.encode()) < 32 or password == secret:
                raise RuntimeError("生产环境需要独立的 KUMOMA_JWT_SECRET（至少 32 字节）。")
            if visitor_secret and (len(visitor_secret.encode()) < 32 or visitor_secret == password):
                raise RuntimeError("生产环境 KUMOMA_VISITOR_SECRET 须至少 32 字节且不能与管理员口令相同。")
            if not site_url:
                raise RuntimeError("生产环境必须配置 KUMOMA_SITE_URL 站点根地址。")
        if not password or not secret:
            logging.warning("开发配置不完整。未配置管理密码时禁用登录。请先运行 scripts/init_local.py，生产环境请配置独立密钥。")
        origins = tuple(s.strip() for s in (env.get("KUMOMA_CORS_ORIGINS") or "").split(",") if s.strip())
        if "*" in origins:
            raise ValueError("KUMOMA_CORS_ORIGINS 请填写完整来源，或留空使用同源代理。")
        manifest = env.get("KUMOMA_STATIC_MANIFEST")
        return cls(
            mode=env.get("KUMOMA_MODE", "demo"),
            password=password,
            secret=secret or secrets.token_urlsafe(48),
            visitor_secret=visitor_secret,
            db=(ROOT / (env.get("KUMOMA_DB_PATH") or "data/kumoma.db")).resolve(),
            uploads=(ROOT / (env.get("KUMOMA_UPLOAD_DIR") or "uploads")).resolve(),
            origins=origins,
            manifest=(ROOT / manifest).resolve() if manifest else None,
            sources=ROOT.parent / "src/content/blog",
            production=production,
            site_url=site_url,
            webhook_url=(env.get("KUMOMA_WEBHOOK_URL") or "").strip(),
            media_storage=(env.get("KUMOMA_MEDIA_STORAGE") or "local").strip().lower(),
            cos_bucket=(env.get("KUMOMA_COS_BUCKET") or "").strip(),
            cos_region=(env.get("KUMOMA_COS_REGION") or "").strip(),
            cos_secret_id=(env.get("KUMOMA_COS_SECRET_ID") or "").strip(),
            cos_secret_key=(env.get("KUMOMA_COS_SECRET_KEY") or "").strip(),
            cos_cdn_base=(env.get("KUMOMA_COS_CDN_BASE") or "").strip(),
            cos_prefix=(env.get("KUMOMA_COS_PREFIX") or "blog").strip(),
        )
