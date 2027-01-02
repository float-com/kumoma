"""仅用标准库。首次安装、升级前置检查、API 启动共用同一份产物约束。"""
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit


def verify_release(manifest: Path, mode: str, origin: str) -> list:
    dist = manifest.parent
    try:
        meta = json.loads((dist / "kumoma-mode.json").read_text("utf-8"))
    except (OSError, ValueError):
        raise ValueError("缺少或损坏的 kumoma-mode.json，请重新构建") from None
    if mode not in ("personal", "demo") or not isinstance(meta, dict) or meta.get("mode") != mode:
        raise ValueError("KUMOMA_MODE 与构建模式不一致")
    parsed = urlsplit(origin)
    host = (parsed.hostname or "").rstrip(".")
    placeholders = ("example", "example.com", "example.org", "example.net")
    if (parsed.scheme not in {"https", "http"} or not host or parsed.username is not None
            or parsed.path not in ("", "/") or origin.removesuffix("/") != meta.get("origin")
            or (mode == "personal" and any(host == d or host.endswith("." + d) for d in placeholders))):
        raise ValueError("KUMOMA_SITE_URL 与构建根地址不一致或仍为占位地址")
    entries = json.loads(manifest.read_text("utf-8"))
    if not isinstance(entries, list) or (mode == "personal" and entries):
        raise ValueError("static-posts.json 必须为数组，personal 必须为空")
    if mode == "personal":
        for folder, reader in (("blog", "read"), ("works", "view")):
            for page in (dist / folder).rglob("*.html"):
                if page.relative_to(dist / folder).as_posix() not in ("index.html", f"{reader}/index.html"):
                    raise ValueError("personal 产物包含静态详情页")
    return entries


def check_target(target: Path, dist: Path) -> str:
    # 与 systemd EnvironmentFile 共享。只接受无引号、无展开的三行非敏感键值。
    required = {"KUMOMA_MODE", "KUMOMA_SITE_URL", "KUMOMA_MEDIA_STORAGE"}
    values = {}
    for line in target.read_text("utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        key, _, value = line.partition("=")
        if (key not in required or key in values or not value
                or any(c.isspace() or c in "'\"\\" for c in value)):
            raise ValueError("release.env 仅允许三个无引号的独立目标字段")
        values[key] = value
    if values.keys() != required or values["KUMOMA_MEDIA_STORAGE"] not in ("cos", "local"):
        raise ValueError("请在 release.env 明确填写模式、站点根地址和存储方式")
    verify_release(dist / "static-posts.json", values["KUMOMA_MODE"], values["KUMOMA_SITE_URL"])
    return values["KUMOMA_MEDIA_STORAGE"]


if __name__ == "__main__":
    try:
        print(check_target(Path(sys.argv[1]), Path(sys.argv[2])))
    except (ValueError, OSError) as error:
        sys.exit(f"发布目标检查失败，请核对 release.env 与静态产物。{error}")
