#!/usr/bin/env node
// Modo foco: levanta el shell, el api-gateway (be-services) y solo los módulos indicados.
//   pnpm dev:focus service-bus
//   pnpm dev:focus storage service-bus --no-api
// Los módulos que no se levanten aparecen en el shell como "offline" con su comando de arranque.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

const remotes = JSON.parse(readFileSync(new URL('../packages/shared-sdk/remotes.json', import.meta.url), 'utf8'))
const args = process.argv.slice(2)
const withApi = !args.includes('--no-api')
const requested = args.filter((arg) => !arg.startsWith('--'))

if (requested.length === 0) {
  console.error('Usage: pnpm dev:focus <module...> [--no-api]')
  console.error(`Modules: ${remotes.map((remote) => remote.id).join(', ')}`)
  process.exit(1)
}

const unknown = requested.filter((id) => !remotes.some((remote) => remote.id === id))
if (unknown.length) {
  console.error(`Unknown module(s): ${unknown.join(', ')}`)
  console.error(`Modules: ${remotes.map((remote) => remote.id).join(', ')}`)
  process.exit(1)
}

const packages = ['@buswatch/shell', ...requested.map((id) => remotes.find((remote) => remote.id === id).packageName)]
if (withApi) packages.push('@buswatch/be-services')

const filters = packages.flatMap((name) => ['--filter', name])
console.log(`[dev:focus] ${packages.join(', ')}`)
for (const id of requested) {
  const remote = remotes.find((item) => item.id === id)
  console.log(`[dev:focus]   ${remote.title.padEnd(12)} http://localhost:5173${remote.route}  (remote :${remote.port})`)
}

// Modo foco = modo federado: el shell carga por Module Federation solo los remotes levantados.
const child = spawn('pnpm', ['--parallel', ...filters, 'run', 'dev'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, BUSWATCH_FEDERATED: 'true' },
})
child.on('exit', (code) => process.exit(code ?? 0))
