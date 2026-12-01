#!/usr/bin/env node
// docker compose con las variables de .env.docker (si existe) y el Docker disponible: el del PATH o,
// en Windows con Docker Engine dentro de WSL, `wsl -- docker` (WSL traduce el directorio actual).
//   node scripts/docker.mjs up -d --build
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const args = ['compose', ...(existsSync(resolve(root, '.env.docker')) ? ['--env-file', '.env.docker'] : []), ...process.argv.slice(2)]

const hasDocker = spawnSync('docker', ['--version'], { stdio: 'ignore', shell: false }).status === 0
const distro = process.env.BUSWATCH_WSL_DISTRO
const [command, prefix] = hasDocker || process.platform !== 'win32' ? ['docker', []] : ['wsl', [...(distro ? ['-d', distro] : []), '--', 'docker']]

const result = spawnSync(command, [...prefix, ...args], { cwd: root, stdio: 'inherit', shell: false })
process.exit(result.status ?? 1)
