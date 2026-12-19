"""输入两次管理密码，输出可写入 backend/.env 的 scrypt 值。"""
from getpass import getpass
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.auth import hash_password

if __name__ == "__main__":
    first = getpass("新管理密码（至少 12 位）: ")
    if not 12 <= len(first) <= 512 or getpass("再次输入密码: ") != first:
        raise SystemExit("密码长度不合要求或两次输入不一致。")
    print("KUMOMA_ADMIN_PASSWORD=" + hash_password(first))
