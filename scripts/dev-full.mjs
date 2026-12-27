// 让 Node 选择当前平台的本地虚拟环境，避免 WindowsApps 占位符。
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const windows = process.platform === 'win32'

// 只管理本次启动的进程。Windows 虚拟环境会由 python.exe 再派生实际解释器。
function terminate(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  if (windows) {
    const result = spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 5000,
    })
    if (result.status !== 0 && child.kill('SIGTERM')) {
      console.error('未能完整停止开发服务进程树，已停止启动进程', child.pid)
      process.exitCode = 1
    }
    return
  }
  // POSIX 子服务各自创建进程组，可以连同派生工具一起停止。
  const signalGroup = (signal) => {
    try {
      process.kill(-child.pid, signal)
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }
  signalGroup('SIGTERM')
  const timeout = setTimeout(() => signalGroup('SIGKILL'), 2000)
  timeout.unref()
  child.once('exit', () => clearTimeout(timeout))
}

export function supervise(services) {
  const children = []
  let stopping = false
  function stop(code) {
    if (stopping) return
    stopping = true
    process.exitCode = code
    for (const child of children) terminate(child)
  }
  const requested = () => stop(0)
  process.once('SIGINT', requested)
  process.once('SIGTERM', requested)
  for (const { program, args, cwd } of services) {
    const child = spawn(program, args, { cwd, stdio: 'inherit', windowsHide: true, detached: !windows })
    children.push(child)
    child.once('error', (error) => {
      console.error(error.message)
      stop(1)
    })
    child.once('exit', (code, signal) => {
      if (stopping) return
      console.error('开发服务提前退出', program, signal ?? code)
      // 常驻服务意外结束时，信号退出或意外的零状态也不应报告启动成功。
      stop(code || 1)
    })
  }
  return children
}

if (import.meta.main ?? (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  const root = fileURLToPath(new URL('../', import.meta.url))
  const backend = resolve(root, 'backend')
  const python = resolve(backend, windows ? '.venv/Scripts/python.exe' : '.venv/bin/python')
  const astro = resolve(root, 'node_modules/astro/astro.js')
  if (!existsSync(python) || !existsSync(astro)) {
    console.error('请先按 README 安装 npm 依赖并建立 backend/.venv。')
    process.exit(1)
  }
  const init = spawnSync(python, ['scripts/init_local.py'], {
    cwd: backend,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (init.status !== 0) process.exit(init.status || 1)
  supervise([
    {
      program: python,
      args: ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000', '--no-access-log'],
      cwd: backend,
    },
    { program: process.execPath, args: [astro, 'dev', '--host', 'localhost', '--port', '4321'], cwd: root },
  ])
}
