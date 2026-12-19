"""只在首次本地启动时生成独立的管理密码和签名密钥。"""
import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
path = root / ".env"

if __name__ == "__main__":
    if path.exists():
        print("保留已有 backend/.env。")
    else:
        config = (root / ".env.example").read_text("utf-8")
        config = config.replace("KUMOMA_ADMIN_PASSWORD=", "KUMOMA_ADMIN_PASSWORD=" + secrets.token_urlsafe(18))
        config = config.replace("KUMOMA_JWT_SECRET=", "KUMOMA_JWT_SECRET=" + secrets.token_urlsafe(48))
        with path.open("x", encoding="utf-8") as file:
            file.write(config)
        path.chmod(0o600)
        print("本地配置已生成。请在 backend/.env 查看 KUMOMA_ADMIN_PASSWORD，仅限本机。")
