#!/usr/bin/env node
// docker compose con las variables de .env.docker (si existe) y el Docker disponible: el del PATH o,
// en Windows con Docker Engine dentro de WSL, `wsl -- docker` (WSL traduce el directorio actual).
//   node scripts/docker.mjs up -d --build
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dockerEnv, ensureTopologyFile, root } from './env.mjs'

export function dockerCommand() {
  const hasDocker = spawnSync('docker', ['--version'], { stdio: 'ignore', shell: false }).status === 0
  if (hasDocker || process.platform !== 'win32') return { command: 'docker', prefix: [] }
  const distro = process.env.BUSWATCH_WSL_DISTRO
  // WSLENV pasa las variables a Linux (compose las usa para interpolar docker-compose.yml).
  return { command: 'wsl', prefix: [...(distro ? ['-d', distro] : []), '--exec', 'docker'] }
}

export function compose(args, options = {}) {
  if (ensureTopologyFile()) console.log('[buswatch] config.json created from config.example.json (Service Bus topology)')
  const env = dockerEnv()
  const { command, prefix } = dockerCommand()
  if (command === 'wsl') {
    const keys = Object.keys(env).filter((key) => /^(SERVICEBUS_|AZURITE_|POSTGRES_|MSSQL_|SQL_|BUSWATCH_|REDIS_)/.test(key))
    env.WSLENV = [env.WSLENV, ...keys.map((key) => (key === 'SERVICEBUS_CONFIG_FILE' ? `${key}/p` : key))].filter(Boolean).join(':')
    // /p convierte la ruta a /mnt/c/…; las relativas se dejan tal cual.
    if (env.SERVICEBUS_CONFIG_FILE?.startsWith('.')) env.WSLENV = env.WSLENV.replace('SERVICEBUS_CONFIG_FILE/p', 'SERVICEBUS_CONFIG_FILE')
  }
  return spawnSync(command, [...prefix, 'compose', ...args], { cwd: root, stdio: options.stdio ?? 'inherit', env, shell: false })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(compose(process.argv.slice(2)).status ?? 1)
}
