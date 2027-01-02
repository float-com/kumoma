#requires -Version 5.1
# 在项目根目录运行 .\deploy\deploy.ps1 -Mode demo -PackageOnly 可仅构建、巡检并生成本地压缩包。
# 首次部署请先照 README 配好 Linux 目录、Python 虚拟环境、systemd、Nginx 和 SSH 密钥。
[CmdletBinding()]
param(
    [ValidateSet('demo', 'personal')][string]$Mode,
    # 在命令行传参或设置本机环境变量，仓库中不保存主机、用户名或密钥。
    [string]$ServerHost = $env:KUMOMA_DEPLOY_HOST,
    [string]$ServerUser = $env:KUMOMA_DEPLOY_USER,
    [ValidateRange(1, 65535)][int]$SshPort = 22,
    [string]$IdentityFile = '',
    # 与 nginx.conf.example 和 kumoma-api.service.example 保持一致。末级为 dist 和 backend。
    [string]$WebRoot = '/var/www/kumoma/dist',
    [string]$BackendRoot = '/opt/kumoma/backend',
    # 与 systemd 中 KUMOMA_DB_PATH 完全一致。服务账号在同级 snapshots/ 存放最近五次升级快照。
    [string]$DatabasePath = '/var/lib/kumoma/kumoma.db',
    [string]$ApiService = 'kumoma-api',
    [ValidateRange(1, 65535)][int]$ApiPort = 8000,
    [switch]$PackageOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Windows PowerShell 5.1 遇到原生命令非零退出码不会自动终止，必须逐步检查。
function Invoke-ReleaseCommand {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program 失败，退出码 $LASTEXITCODE" }
}

if ($Mode -cnotin @('demo', 'personal')) { throw '请显式指定 -Mode demo 或 -Mode personal（含 -PackageOnly）。' }
if (-not $PackageOnly) {
    if ($ServerHost -notmatch '\A[a-zA-Z0-9][a-zA-Z0-9.-]*\z' -or
        $ServerUser -notmatch '\A[a-zA-Z_][a-zA-Z0-9_-]*\z') {
        throw '请指定 -ServerHost（域名或 IPv4）和 -ServerUser，或使用 -PackageOnly。'
    }
    if ($WebRoot -cnotmatch '\A(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/dist\z' -or
        $BackendRoot -cnotmatch '\A(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/backend\z' -or
        $DatabasePath -cnotmatch '\A(/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\z' -or
        $DatabasePath.StartsWith("$WebRoot/") -or $DatabasePath.StartsWith("$BackendRoot/app/") -or
        $WebRoot.StartsWith("$BackendRoot/") -or $BackendRoot.StartsWith("$WebRoot/") -or
        $ApiService -notmatch '\A[a-zA-Z0-9][a-zA-Z0-9_-]*\z') {
        throw '远程路径必须是相互独立的绝对目录，且服务名和路径不得含空格、转义符或上级目录。'
    }
    $target = "$ServerUser@$ServerHost"
    $options = @('-o', "Port=$SshPort", '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
                 '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=20')
    if ($IdentityFile) {
        $key = Get-Item -LiteralPath $IdentityFile -ErrorAction Stop
        if ($key.PSIsContainer) { throw '请指定 SSH 私钥文件路径。' }
        $options += @('-i', $key.FullName)
    }
    Get-Command ssh.exe, scp.exe -CommandType Application -ErrorAction Stop | Out-Null
}

Get-Command npm.cmd, tar.exe -CommandType Application -ErrorAction Stop | Out-Null
$root = Split-Path -Parent $PSScriptRoot
$release = 'kumoma-' + [guid]::NewGuid().ToString('N')
$archive = Join-Path ([IO.Path]::GetTempPath()) "$release.tar.gz"
$helper = Join-Path $PSScriptRoot 'release.sh'
$keep = $false
$previousMode = $env:PUBLIC_KUMOMA_MODE
Push-Location -LiteralPath $root
try {
    $env:PUBLIC_KUMOMA_MODE = $Mode
    Write-Host '[1/4] 本地构建静态网站并巡检站内链接'
    Invoke-ReleaseCommand 'npm.cmd' @('run', 'build')
    Invoke-ReleaseCommand 'npm.cmd' @('run', 'verify')

    Write-Host '[2/4] 按文件清单打包静态资源、API 源码和生产依赖'
    # 只允许这三类文件。拒绝链接和私有配置，避免把本机数据库、图床或缓存发到服务器。
    $files = foreach ($entry in @('dist', 'backend/app', 'backend/requirements.txt')) {
        $base = Get-Item -LiteralPath $entry -Force
        if ($base.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "不打包链接 $entry" }
        $items = if ($base.PSIsContainer) { Get-ChildItem -LiteralPath $entry -Recurse -Force } else { $base }
        foreach ($item in $items) {
            $relative = $item.FullName.Substring($root.Length + 1).Replace('\', '/')
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "不打包链接 $relative" }
            if ($item.PSIsContainer) { continue }
            if ($relative -match '(^|/)(\.env[^/]*|\.git|\.venv|__pycache__|CODEX[^/]*_PROMPT\.md|[^/]*\.(db(-wal|-shm)?|sqlite3?|pyc|pyo|pem|key))(/|$)') {
                if ($relative.StartsWith('dist/')) { throw "静态目录包含私有文件 $relative" }
                continue
            }
            if ($entry -eq 'backend/app' -and $item.Extension -ne '.py') { continue }
            $relative
        }
    }
    foreach ($required in @('dist/index.html', 'dist/resume/index.html', 'dist/static-posts.json', 'dist/kumoma-mode.json',
                             'backend/app/main.py', 'backend/requirements.txt')) {
        if ($files -cnotcontains $required) { throw "发布包缺少 $required" }
    }
    # 由 Windows tar 遍历已巡检的 dist，避免 -T 清单按本机代码页误读中文资源名。
    # 后端按文件传参，确保不引入本地的运行数据和缓存。
    $apiFiles = @($files | Where-Object { $_.StartsWith('backend/') })
    Invoke-ReleaseCommand 'tar.exe' (@('-czf', $archive, 'dist') + $apiFiles)
    $hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Host "文件数 $($files.Count)，SHA256 $hash"
    if ($PackageOnly) {
        $keep = $true
        Write-Host '只打包，未建立 SSH 连接。压缩包位于'
        Write-Output $archive
        return
    }

    Write-Host '[3/4] 通过 SSH 创建本次发布专用的临时目录并上传'
    $stage = Invoke-ReleaseCommand 'ssh.exe' ($options + @($target, 'mktemp -d /tmp/kumoma.XXXXXXXXXX'))
    if ($stage -isnot [string] -or $stage -cnotmatch '\A/tmp/kumoma\.[A-Za-z0-9]{10}\z') {
        throw '服务器没有返回合法的临时目录。'
    }
    try {
        Invoke-ReleaseCommand 'scp.exe' ($options + @($archive, "${target}:$stage/site.tar.gz"))
        Invoke-ReleaseCommand 'scp.exe' ($options + @($helper, "${target}:$stage/release.sh"))
        Write-Host '[4/4] 远程验证压缩包、安装依赖、切换版本并检查 API 和 Nginx'
        $command = "bash '$stage/release.sh' '$stage/site.tar.gz' '$hash' '$WebRoot' '$BackendRoot' '$ApiService' '$ApiPort' '$DatabasePath'"
        Invoke-ReleaseCommand 'ssh.exe' ($options + @($target, $command))
    }
    finally {
        # 只清理本次上传的两个临时文件。清理失败不掩盖发布命令的原始错误。
        try {
            Invoke-ReleaseCommand 'ssh.exe' ($options + @($target, "rm -f -- '$stage/site.tar.gz' '$stage/release.sh' && rmdir -- '$stage'"))
        } catch { Write-Warning "未能清理远程临时目录 $stage" }
    }
    Write-Host '发布完成，服务与健康检查均已通过。'
}
finally {
    $env:PUBLIC_KUMOMA_MODE = $previousMode
    Pop-Location
    if (-not $keep) { Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue }
}
