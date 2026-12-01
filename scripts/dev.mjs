#!/usr/bin/env node
// `pnpm dev`: todo lo necesario para desarrollar, en un comando.
//   1. pnpm install si falta (clon nuevo).
//   2. Emuladores en Docker (Azurite, Service Bus + SQL Server, PostgreSQL). Si un puerto ya responde (p. ej. un
//      Azurite propio) ese emulador se reutiliza en vez de levantar otro. Sin Docker se sigue igual: cada
//      módulo muestra su botón "Spin up".
//   3. Backend único (api-gateway :4000) y frontend único (shell :5173, con los 9 módulos) con hot reload.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createConnection } from 'node:net'
import { resolve } from 'node:path'
import { compose, dockerCommand } from './docker.mjs'
import { dockerEnv, ensureTopologyFile, root } from './env.mjs'

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
/** En Windows el proceso es un cmd con node debajo: se mata el árbol completo. */
function stop(child) {
  if (child.exitCode !== null) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGTERM')
}

const log = (message) => console.log(`\x1b[36m[buswatch]\x1b[0m ${message}`)

const EMULATORS = [
  { service: 'buswatch-azurite', port: 10000, label: 'Azurite' },
  { service: 'buswatch-servicebus', port: 5672, label: 'Service Bus emulator' },
  { service: 'buswatch-postgres', port: 5432, label: 'PostgreSQL' },
]

function portOpen(port) {
  return new Promise((done) => {
    const socket = createConnection({ host: '127.0.0.1', port })
    socket.setTimeout(800)
    socket.once('connect', () => (socket.destroy(), done(true)))
    socket.once('timeout', () => (socket.destroy(), done(false)))
    socket.once('error', () => done(false))
  })
}

if (!existsSync(resolve(root, 'node_modules'))) {
  log('First run: pnpm install')
  if (spawnSync(pnpm, ['install'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' }).status !== 0) process.exit(1)
}

if (ensureTopologyFile()) log('config.json created from config.example.json (Service Bus topology, git-ignored)')

if (process.argv.includes('--no-infra')) {
  log('Skipping emulators (--no-infra)')
} else {
  const { command } = dockerCommand()
  const dockerOk = spawnSync(command, command === 'wsl' ? ['--exec', 'docker', 'info'] : ['info'], { stdio: 'ignore', shell: false }).status === 0
  if (!dockerOk) {
    log('Docker is not running: starting without emulators (each module shows "Spin up").')
  } else {
    // Los contenedores de Buswatch siempre pasan por `compose up -d`: no hace nada si están al día y los recrea si
    // cambió su configuración (p. ej. el config.json montado). Solo se salta un emulador cuando su puerto lo
    // ocupa otra cosa (un Azurite propio, otro compose).
    const running = new Set(
      (compose(['ps', '--services', '--status', 'running'], { stdio: 'pipe' }).stdout?.toString() ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
    )
    const pending = []
    for (const emulator of EMULATORS) {
      if (!running.has(emulator.service) && (await portOpen(emulator.port))) log(`${emulator.label}: another container already listens on :${emulator.port}, reusing it`)
      else pending.push(emulator)
    }
    if (pending.length) {
      log(`Emulators in Docker: ${pending.map((item) => item.label).join(', ')}`)
      const result = compose(['up', '-d', ...pending.map((item) => item.service)])
      if (result.status !== 0) log('docker compose failed: continuing; the modules show what is missing.')
    }
  }
}

log('Backend http://localhost:4000 · Frontend http://localhost:5173')
const env = dockerEnv()
const children = [
  ['back', ['--filter', '@buswatch/be-services', 'dev']],
  ['front', ['--filter', '@buswatch/shell', 'dev']],
].map(([name, args]) => {
  // stdin 'ignore': with it inherited, Ctrl+C makes cmd (pnpm.cmd) ask "Terminate batch job (Y/N)?" and
  // pnpm dev hangs waiting for an answer that terminals with their own UI never show.
  const child = spawn(pnpm, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' })
  const color = name === 'back' ? '\x1b[35m' : '\x1b[32m'
  const prefix = (chunk) => chunk.toString().split(/\r?\n/).filter(Boolean).map((line) => `${color}[${name}]\x1b[0m ${line}`).join('\n')
  child.stdout.on('data', (chunk) => console.log(prefix(chunk)))
  child.stderr.on('data', (chunk) => console.error(prefix(chunk)))
  child.on('exit', (code) => {
    log(`${name} exited (${code ?? 'signal'}); stopping the other one`)
    for (const other of children) if (other !== child) stop(other)
    process.exitCode = code ?? 1
  })
  return child
})

// Ctrl+C: kill both process trees (taskkill /T is synchronous) and exit; nothing is left waiting.
let stopping = false
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (stopping) process.exit(130)
    stopping = true
    log('Stopping backend and frontend…')
    children.forEach(stop)
    process.exit(130)
  })
}
