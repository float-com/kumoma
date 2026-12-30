#!/usr/bin/env bash
# 由 deploy.ps1 调用，只适用于 Nginx。数据目录由服务账号独占，部署账号只切换代码。
set -Eeuo pipefail
umask 022

# 生产环境将本脚本另装为 root 持有的固定命令。只以服务账号跑这个入口，无需授权 sudo python。
snapshot_db() {
    /usr/bin/python3 -I -S -B - "$1" <<'PY'
from contextlib import closing
from datetime import datetime, timezone
import os
from pathlib import Path
import re
import sqlite3
import sys
from tempfile import NamedTemporaryFile
from time import monotonic

db = Path(sys.argv[1])
if not db.is_absolute() or db.parent.resolve(strict=True) != db.parent or db.is_symlink():
    sys.exit("请核对 SQLite 绝对路径，数据库和父目录不能使用符号链接")
# root 只在快照子进程中降权，避免快照目录或 WAL 旁文件变成 root 独占。
owner = db.parent.stat()
if os.geteuid() == 0 and owner.st_uid != 0:
    os.setgroups([])
    os.setgid(owner.st_gid)
    os.setuid(owner.st_uid)
try:
    db.stat()
except FileNotFoundError:
    sys.exit(0)

os.umask(0o077)
folder = db.parent / "snapshots"
folder.mkdir(mode=0o700, exist_ok=True)
if folder.is_symlink() or not folder.is_dir() or folder.stat().st_uid != os.geteuid():
    sys.exit("快照目录不安全，停止升级")
folder.chmod(0o700)
stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
target = folder / f"{db.name}.pre-{stamp}.sqlite3"
deadline = monotonic() + 120

def progress(status, remaining, total):
    if monotonic() > deadline:
        raise TimeoutError("数据库快照超时，停止升级")

with NamedTemporaryFile(dir=folder, delete=False) as tmp:
    pending = Path(tmp.name)
try:
    with closing(sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)) as source, \
            closing(sqlite3.connect(pending)) as dest:
        source.backup(dest, pages=256, progress=progress)
        dest.execute("PRAGMA journal_mode=DELETE")
        if dest.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            sys.exit("快照完整性检查失败，停止升级")
    pending.chmod(0o600)
    pending.replace(target)
finally:
    pending.unlink(missing_ok=True)
pattern = re.compile(re.escape(db.name) + r"\.pre-\d{8}T\d{12}Z\.sqlite3")
copies = sorted(p for p in folder.iterdir() if pattern.fullmatch(p.name) and not p.is_symlink() and p.is_file())
for old in copies[:-5]:
    old.unlink()
print(target)
PY
}
if [[ $# == 2 && $1 == --snapshot ]]; then
    snapshot_db "$2"
    exit
fi
[[ $# == 6 || $# == 7 ]] || { echo '发布参数不完整' >&2; exit 2; }
archive=$1
digest=$2
web=$3
backend=$4
service=$5
port=$6
database=${7:-/var/lib/kumoma/kumoma.db}
[[ $web =~ ^(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/dist$ &&
   $backend =~ ^(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/backend$ &&
   $database =~ ^(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$ &&
   $database != "$web/"* && $database != "$backend/app/"* &&
   $web != "$backend/"* && $backend != "$web/"* &&
   $service =~ ^[a-zA-Z0-9][a-zA-Z0-9_-]*$ && $port =~ ^[1-9][0-9]{0,4}$ && $port -le 65535 &&
   $digest =~ ^[0-9a-f]{64}$ ]] || { echo '发布参数无效' >&2; exit 2; }
printf '%s  %s\n' "$digest" "$archive" | sha256sum -c -
parent=$(dirname "$web")
python=$backend/.venv/bin/python
for dir in "$web" "$backend" "$backend/app"; do
    [[ -d $dir && $(realpath "$dir") == "$dir" ]] || { echo "请先准备非符号链接目录 $dir" >&2; exit 1; }
done
admin=()
if (( EUID != 0 )); then admin=(sudo -n); fi
exec 9>"$backend/.deploy.lock"
flock -n 9 || { echo '已有发布任务在运行' >&2; exit 1; }

# 首次允许普通目录，后续只接管本脚本创建并标记、位于 backend 直属目录的虚拟环境。
old_env=''
if [[ -L $backend/.venv ]]; then
    old_env=$(readlink "$backend/.venv")
    [[ ${old_env%/*} == "$backend" && ${old_env##*/} =~ ^\.venv-release\.[a-zA-Z0-9]{10}$ &&
       $(realpath "$old_env") == "$old_env" && -f $old_env/.kumoma-venv ]] ||
        { echo '拒绝接管未受管的虚拟环境链接' >&2; exit 1; }
fi
[[ -w $parent && -w $backend && -x $python && -f $backend/requirements.txt &&
   ! -L $backend/requirements.txt ]] || { echo '请检查服务器初始化与部署账号权限' >&2; exit 1; }
"${admin[@]}" nginx -t
"${admin[@]}" systemctl is-active --quiet nginx

# Linux 同一文件系统内原子交换两个已有路径，旧版移到预备位。无此能力则停止发布。
exchange() {
    python3 -I -S - "$1" "$2" <<'PY'
import ctypes
import os
import sys

libc = ctypes.CDLL(None, use_errno=True)
AT_FDCWD, RENAME_EXCHANGE = -100, 2
left, right = map(os.fsencode, sys.argv[1:])
if libc.renameat2(AT_FDCWD, left, AT_FDCWD, right, RENAME_EXCHANGE):
    err = ctypes.get_errno()
    raise OSError(err, os.strerror(err))
PY
}

work=''
assets=''
new_env=''
snapshot=''
declare -a active=() staged=() identities=()
switch_path() {
    # 先记下待切入的 inode，信号在交换调用中到达时也能区分是否已经切换。
    local identity
    identity=$(stat -c '%d:%i' -- "$2")
    identities+=("$identity")
    staged+=("$2")
    active+=("$1")
    exchange "$1" "$2"
}

api_ready() {
    local attempt
    for attempt in {1..12}; do
        if curl --fail --silent --max-time 3 "http://127.0.0.1:$port/api/health" |
            "$python" -c 'import json,sys; sys.exit(json.load(sys.stdin).get("status") != "ok")' 2>/dev/null; then
            return 0
        fi
        sleep 1
    done
    return 1
}

finish() {
    local code=$? incomplete=0 restart=0 i
    trap - EXIT
    trap '' HUP INT TERM
    set +e
    if (( code != 0 )); then
        if [[ -n $snapshot ]]; then
            echo "仅回滚应用，不覆盖数据库。升级前快照 $snapshot" >&2
            echo "如需恢复数据，请先停止 $service，另存当前库和 WAL，再人工核验并恢复快照。" >&2
        fi
        for ((i=${#active[@]}-1; i>=0; i--)); do
            if [[ $(stat -c '%d:%i' -- "${active[i]}") == "${identities[i]}" ]]; then
                exchange "${active[i]}" "${staged[i]}" || incomplete=1
                restart=1
            elif [[ $(stat -c '%d:%i' -- "${staged[i]}") != "${identities[i]}" ]]; then
                incomplete=1
            fi
        done
        # 即使在首次 restart 前失败，只要换过虚拟环境，也必须重启还原后的服务。
        if (( restart )); then
            "${admin[@]}" systemctl restart "$service" || incomplete=1
            if ! api_ready; then
                echo '严重告警：回滚后 /api/health 仍未就绪' >&2
                incomplete=1
            fi
            "${admin[@]}" systemctl is-active --quiet "$service" || incomplete=1
        fi
    fi
    if (( incomplete )); then
        echo "自动恢复未完成，请保留现场并检查 $work 和 $assets" >&2
        exit 1
    fi
    # 只清理临时目录及已确认退出使用的受管环境，不跟随 .venv 链接。
    if [[ -n $new_env ]]; then
        if (( code != 0 )); then
            rm -rf -- "$new_env"
        elif [[ -n $old_env ]]; then
            rm -rf -- "$old_env"
        fi
    fi
    [[ $work == "$backend/.release."?????????? ]] && rm -rf -- "$work"
    [[ $assets == "$parent/.release."?????????? ]] && rm -rf -- "$assets"
    exit "$code"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
work=$(mktemp -d "$backend/.release.XXXXXXXXXX")
assets=$(mktemp -d "$parent/.release.XXXXXXXXXX")
tar -xzf "$archive" --no-same-owner --no-same-permissions -C "$work"
[[ -s $work/dist/index.html && -s $work/dist/resume/index.html &&
   -s $work/dist/static-posts.json && -s $work/backend/app/main.py &&
   -s $work/backend/requirements.txt && -z $(find "$work" -type l -print -quit) ]]
mv -T -- "$work/dist" "$assets/next"
chmod -R u=rwX,go=rX "$assets/next" "$work/backend/app"
chmod 644 "$work/backend/requirements.txt"

# 先记录本版自有的哈希文件，再补上一版。清单随 app 一起回滚，不把旧版文件逐次累积。
python3 -I -S - "$web" "$assets/next" "$backend/app" "$work/backend/app" <<'PY'
import json
from pathlib import Path
import re
import shutil
import sys

web, target, app, staged = map(Path, sys.argv[1:])
old, new = web / "_astro", target / "_astro"
index = ".kumoma-astro-files.json"

def hashed_files(folder):
    if not folder.is_dir() or folder.is_symlink():
        return set()
    return {p.name for p in folder.iterdir()
            if re.search(r"\.[\w-]{8}\.[a-zA-Z0-9]+$", p.name, re.ASCII)
            and not p.is_symlink() and p.is_file()}

current = hashed_files(new)
(staged / index).write_text(json.dumps(sorted(current)), encoding="utf-8")
previous = hashed_files(old)
if (app / index).is_file():
    previous.intersection_update(json.loads((app / index).read_text(encoding="utf-8")))
new.mkdir(exist_ok=True)
for name in previous - current:
    shutil.copy2(old / name, new / name)
PY

# 只取存储模式，不执行或输出 .env。若密钥文件仅服务账号可读，沿用现有 SDK，
# 最终由服务在启动时按实际配置再次检查。
cos_ready() {
    "$1" -I -B -c 'from qcloud_cos import CosConfig, CosS3Client' 2>/dev/null
}
storage=local
if [[ -r $backend/.env ]]; then
    storage=$("$python" -I -B - "$backend/.env" <<'PY'
import sys
from dotenv import dotenv_values

config = dotenv_values(sys.argv[1], encoding="utf-8-sig", interpolate=False)
print((config.get("KUMOMA_MEDIA_STORAGE") or "local").strip().lower())
PY
    )
elif cos_ready "$python"; then
    storage=cos
fi
extra=()
if [[ $storage == cos ]]; then extra+=(cos-python-sdk-v5); fi

check_env() {
    "$1" -m pip check
    if [[ $storage == cos ]] && ! cos_ready "$1"; then
        echo 'COS 依赖缺失或不可用，请检查 cos-python-sdk-v5，停止发布' >&2
        return 1
    fi
}

# 虚拟环境中的命令含绝对路径，故新环境就地创建、检查后只切换入口链接。
if ! cmp -s "$backend/requirements.txt" "$work/backend/requirements.txt"; then
    new_env=$(mktemp -d "$backend/.venv-release.XXXXXXXXXX")
    # 从基础解释器建环境，防止新 bin/python 链回旧 .venv，切换后形成循环。
    base_python=$("$python" -I -c '
from pathlib import Path
import sys
exe = "python%d.%d" % sys.version_info[:2]
print((Path(sys.base_exec_prefix) / "bin" / exe).resolve(strict=True))')
    [[ -x $base_python && $base_python != "$backend/"* ]] ||
        { echo '请检查服务器 Python 基础解释器路径' >&2; exit 1; }
    "$base_python" -m venv "$new_env"
    "$new_env/bin/python" -m pip install --disable-pip-version-check --no-cache-dir "${extra[@]}" -r "$work/backend/requirements.txt"
    check_env "$new_env/bin/python"
    touch "$new_env/.kumoma-venv"
    chmod 755 "$new_env"
    ln -s -- "$new_env" "$work/venv"
else
    check_env "$python"
fi
# 在第一个原子交换前备份。读取权限、空间、完整性等任何失败都必须中止发布。
if (( EUID == 0 )) || [[ -O $(dirname "$database") ]]; then
    snapshot=$(snapshot_db "$database")
else
    snapshot=$(sudo -n -u kumoma /usr/local/libexec/kumoma-release --snapshot "$database")
fi
if [[ -n $snapshot ]]; then
    echo "升级前 SQLite 快照 $snapshot（仅人工恢复）"
elif "${admin[@]}" systemctl is-active --quiet "$service"; then
    echo "$service 正在运行但找不到数据库 $database，请核对 -DatabasePath 与 KUMOMA_DB_PATH，已停止升级" >&2
    exit 1
else
    # 仅放行明确的未激活状态，不能把 sudo 拒绝或服务查询失败当成首次安装。
    if (( $? != 3 )); then
        echo "无法确认 $service 已停止，请检查服务状态并核对 -DatabasePath 与 KUMOMA_DB_PATH" >&2
        exit 1
    fi
    echo "目标数据库尚不存在，未创建快照 $database"
fi
if [[ -n $new_env ]]; then
    switch_path "$backend/.venv" "$work/venv"
fi
switch_path "$backend/app" "$work/backend/app"
switch_path "$backend/requirements.txt" "$work/backend/requirements.txt"
switch_path "$web" "$assets/next"
"${admin[@]}" systemctl restart "$service"
api_ready || { echo 'API 健康检查超时' >&2; exit 1; }
"${admin[@]}" systemctl is-active --quiet "$service"
"${admin[@]}" nginx -t
"${admin[@]}" systemctl is-active --quiet nginx
echo 'FastAPI /api/health 正常，Nginx 配置和运行状态正常。'
