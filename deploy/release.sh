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
for dir in "$web" "$backend" "$backend/app" "$backend/.venv"; do
    [[ -d $dir && $(realpath "$dir") == "$dir" ]] || { echo "请先准备非符号链接目录 $dir" >&2; exit 1; }
done
[[ -w $parent && -w $backend && -x $python && -f $backend/requirements.txt &&
   ! -L $backend/requirements.txt ]] || { echo '请检查服务器初始化与部署账号权限' >&2; exit 1; }

admin=()
if (( EUID != 0 )); then admin=(sudo -n); fi
exec 9>"$backend/.deploy.lock"
flock -n 9 || { echo '已有发布任务在运行' >&2; exit 1; }
"${admin[@]}" nginx -t
"${admin[@]}" systemctl is-active --quiet nginx

# 同一文件系统内用目录重命名切换版本。失败时先恢复原文件，再重启旧服务。
work=''
assets=''
restore() {
    local current=$1 previous=$2
    [[ -e $previous ]] || return 0
    if [[ -e $current ]]; then mv -T -- "$current" "$previous.failed" || return 1; fi
    mv -T -- "$previous" "$current"
}
finish() {
    local code=$? incomplete=0
    trap - EXIT HUP INT TERM
    set +e
    if (( code != 0 )) && [[ -n $work ]]; then
        echo '发布中断，正在恢复已切换的文件。' >&2
        if [[ -n $assets ]]; then restore "$web" "$assets/previous" || incomplete=1; fi
        restore "$backend/requirements.txt" "$work/previous-requirements" || incomplete=1
        restore "$backend/app" "$work/previous-app" || incomplete=1
        restore "$backend/.venv" "$work/previous-venv" || incomplete=1
        if [[ -f $work/restart ]]; then
            "${admin[@]}" systemctl restart "$service" || incomplete=1
        fi
    fi
    if (( incomplete )); then
        echo "自动恢复未完成，请保留现场并检查 $work 和 $assets" >&2
        exit 1
    fi
    # 只删除本进程通过 mktemp 生成的目录，不触碰 .env、数据库和用户上传文件。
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
   -s $work/backend/requirements.txt ]]
mv -T -- "$work/dist" "$assets/next"
chmod -R u=rwX,go=rX "$assets/next" "$work/backend/app"
chmod 644 "$work/backend/requirements.txt"

# 依赖未变时不联网。发生变化才备份原虚拟环境，保留 .venv 的绝对路径。
if ! cmp -s "$backend/requirements.txt" "$work/backend/requirements.txt"; then
    cp -a --reflink=auto -- "$backend/.venv" "$work/venv-copy"
    mv -T -- "$work/venv-copy" "$work/previous-venv"
    "$python" -m pip install --disable-pip-version-check --no-cache-dir -r "$work/backend/requirements.txt"
fi
"$python" -m pip check
mv -T -- "$backend/app" "$work/previous-app"
mv -T -- "$work/backend/app" "$backend/app"
mv -T -- "$backend/requirements.txt" "$work/previous-requirements"
mv -T -- "$work/backend/requirements.txt" "$backend/requirements.txt"
mv -T -- "$web" "$assets/previous"
mv -T -- "$assets/next" "$web"
touch "$work/restart"
"${admin[@]}" systemctl restart "$service"
for attempt in {1..12}; do
    if curl --fail --silent --max-time 3 "http://127.0.0.1:$port/api/health" |
        "$python" -c 'import json,sys; sys.exit(json.load(sys.stdin).get("status") != "ok")' 2>/dev/null; then
        "${admin[@]}" systemctl is-active --quiet "$service"
        "${admin[@]}" nginx -t
        "${admin[@]}" systemctl is-active --quiet nginx
        echo 'FastAPI /api/health 正常，Nginx 配置和运行状态正常。'
        exit 0
    fi
    sleep 1
done
echo 'API 健康检查超时' >&2
exit 1
