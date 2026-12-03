#!/usr/bin/env node
// Compila el shell y cada microfrontend existente como bundles independientes y los reúne en un
// directorio servible: <out>/ (shell), <out>/remotes/<id>/ (remotes) y <out>/remotes.config.json.
//   node scripts/build-web.mjs [outDir=dist-web]
import { execSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const out = resolve(root, process.argv[2] ?? 'dist-web')
const remotes = JSON.parse(readFileSync(resolve(root, 'packages/shared-sdk/remotes.json'), 'utf8'))

const run = (command, env = {}) => execSync(command, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } })

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

console.log('\n[build-web] @buswatch/shell')
run('pnpm --filter @buswatch/shell build', { BUSWATCH_PUBLIC_PATH: '/', BUSWATCH_FEDERATED: 'true' })
cpSync(resolve(root, 'packages/shell/dist'), out, { recursive: true })

const config = {}
for (const remote of remotes) {
  const dir = resolve(root, `packages/mfe-${remote.id}`)
  if (!existsSync(resolve(dir, 'package.json'))) {
    console.log(`[build-web] skip ${remote.packageName} (not created yet)`)
    continue
  }
  const publicPath = `/remotes/${remote.id}/`
  console.log(`\n[build-web] ${remote.packageName} -> ${publicPath}`)
  run(`pnpm --filter ${remote.packageName} build`, { BUSWATCH_PUBLIC_PATH: publicPath })
  cpSync(resolve(dir, 'dist'), resolve(out, `remotes/${remote.id}`), { recursive: true })
  config[remote.id] = `${publicPath}remoteEntry.js`
}

writeFileSync(resolve(out, 'remotes.config.json'), `${JSON.stringify(config, null, 2)}\n`)
console.log(`\n[build-web] ${Object.keys(config).length} remote(s) -> ${out}`)
