import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'

// 在独立 Node 进程里测试真实的监督器。服务仅监听系统分配的临时端口，完全绕开 .env 和业务数据库。
const server = `
  const s=require('node:net').createServer()
  s.listen(0,'127.0.0.1',()=>console.log('ready',s.address().port))
`
const tree = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(server)}],{stdio:'inherit',windowsHide:true})`
const moduleURL = new URL('../scripts/dev-full.mjs', import.meta.url).href

async function exercise(t, action) {
  const fixture = `
    import { supervise } from '${moduleURL}'
    const [a,b]=supervise([
      {program:process.execPath,args:['-e',${JSON.stringify(server)}]},
      {program:process.execPath,args:['-e',${JSON.stringify(tree)}]},
    ])
    process.once('message',(action)=>{
      process.disconnect()
      if(action==='crash')a.kill('SIGTERM')
      else if(action==='stop')process.emit('SIGINT')
      else process.emit('SIGTERM')
    })
  `
  const child = spawn(process.execPath, ['--input-type=module', '-e', fixture], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  const closed = once(child, 'close')
  t.after(async () => {
    if (child.connected) child.send('stop')
    await closed
  })
  let stdout = '',
    stderr = ''
  child.stderr.on('data', (c) => {
    stderr += c
  })
  const ports = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('启动超时 ' + stderr)), 10000)
    child.stdout.on('data', (c) => {
      stdout += c
      const matches = [...stdout.matchAll(/ready (\d+)\r?\n/g)]
      if (matches.length === 2) {
        clearTimeout(timeout)
        resolve(matches.map((m) => Number(m[1])))
      }
    })
    child.once('exit', () => {
      clearTimeout(timeout)
      reject(Error('提前退出 ' + stderr))
    })
  })
  child.send(action)
  const [code, signal] = await closed
  assert.equal(signal, null, stderr)
  assert.equal(code, action === 'crash' ? 1 : 0, stderr)
  for (const port of ports) {
    const probe = createServer()
    probe.listen(port, '127.0.0.1')
    await once(probe, 'listening')
    await new Promise((resolve) => probe.close(resolve))
  }
}

test('dev:full 主动中断与终止均退出 0，子进程树的监听端口立即可复用', async (t) => {
  for (const action of ['stop', 'terminate']) await exercise(t, action)
})
test('dev:full 子服务意外被终止返回非零并释放另一服务的派生进程', async (t) => exercise(t, 'crash'))
test('dev:full 启动失败保留非零退出码', async () => {
  const code = `import {supervise} from '${moduleURL}';supervise([{program:'not-a-kumoma-service-'+process.pid, args:[]}])`
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], {
    windowsHide: true,
    stdio: 'ignore',
  })
  assert.equal((await once(child, 'close'))[0], 1)
})
