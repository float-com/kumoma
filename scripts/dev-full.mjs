// 让 Node 选择当前平台的本地虚拟环境，避免 WindowsApps 占位符。
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const backend = resolve(root, 'backend')
const python = resolve(
  backend,
  process.platform === 'win32' ? '.venv/Scripts/python.exe' : '.venv/bin/python',
)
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
if (init.status !== 0) process.exit(1)
const children = []
let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM')
  }
}
function start(program, args, cwd) {
  const child = spawn(program, args, { cwd, stdio: 'inherit', windowsHide: true })
  children.push(child)
  child.once('error', (e) => {
    console.error(e.message)
    stop(1)
  })
  child.once('exit', (code) => stop(code ?? 0))
}
process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
start(
  python,
  ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8000', '--no-access-log'],
  backend,
)
start(process.execPath, [astro, 'dev', '--host', 'localhost', '--port', '4321'], root)
