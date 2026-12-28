#!/usr/bin/env bash
# 由 deploy.ps1 调用。解包、依赖安装和文件替换使用 SSH 部署账号，只有服务检查和重启需要 sudo。
set -Eeuo pipefail
umask 022
[[ $# == 6 ]] || { echo '发布参数不完整' >&2; exit 2; }
archive=$1
digest=$2
web=$3
backend=$4
service=$5
port=$6
[[ $web =~ ^(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/dist$ &&
   $backend =~ ^(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/backend$ &&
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
    switch_path "$backend/.venv" "$work/venv"
else
    check_env "$python"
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
