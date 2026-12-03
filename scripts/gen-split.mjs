#!/usr/bin/env node
// Regenera la parte por módulo de docker-compose.split.yml y docker/nginx.edge.conf a partir de
// packages/shared-sdk/remotes.json. Lo anterior a la línea MARKER de cada archivo (cabecera, anclas, mapas)
// se edita a mano y se conserva. Ejecutar al agregar un módulo:  node scripts/gen-split.mjs
// Puerto de cada svc-<id>: el del remote - 1180 (5181 -> 4001 … 5189 -> 4009).
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const MARKER = '# ── generado por scripts/gen-split.mjs (no editar debajo) ──'
const remotes = JSON.parse(readFileSync(resolve(root, 'packages/shared-sdk/remotes.json'), 'utf8'))
const svcPort = (remote) => remote.port - 1180
const portOf = (id) => svcPort(remotes.find((remote) => remote.id === id))

// Superficies emuladas que llaman las apps (además de /api/<id>/) y el svc que las atiende.
const NATIVE = [
  ['~ ^/(v2|v2\\.1|ai|live|v1|otlp)/', 'telemetry'],
  ['/entra/', 'gateway'],
  ['/apim/', 'gateway'],
  ['/msi/', 'gateway'],
  ['/kv/', 'vault'],
  ['/appconfig/', 'vault'],
  ['/mock/', 'sandbox'],
]

function rewrite(file, body, indent = '', suffix = '') {
  const path = resolve(root, file)
  const current = readFileSync(path, 'utf8')
  const index = current.indexOf(MARKER)
  if (index < 0) throw new Error(`${file}: missing marker line "${MARKER}"`)
  writeFileSync(path, `${current.slice(0, index)}${MARKER}\n${body.map((line) => (line ? indent + line : line)).join('\n')}\n${suffix}`)
}

// Extra settings for modules that talk to another module or publish ports of their own.
const gatewayRemote = remotes.find((remote) => remote.id === 'gateway')
const EXTRA = {
  storage: {
    env: gatewayRemote ? [`STORAGE_IDENTITY_URL: http://buswatch-svc-gateway:${svcPort(gatewayRemote)}`] : [],
    // Storage RBAC proxy (HTTPS): Blob and Queue.
    ports: ['10100:10100', '10101:10101'],
  },
  vault: {
    env: gatewayRemote ? [`VAULT_IDENTITY_URL: http://buswatch-svc-gateway:${svcPort(gatewayRemote)}`] : [],
    // Key Vault over HTTPS (Entra auth).
    ports: ['10102:10102'],
  },
  gateway: {
    // APIM over HTTPS (local CA).
    ports: ['10443:10443'],
  },
  'container-apps': {
    // External ingress of each Container App.
    ports: ['18080-18099:18080-18099'],
  },
}

// docker-compose.split.yml: servicios por módulo (indentados dentro de "services:").
const services = []
for (const remote of remotes) {
  services.push(
    `buswatch-svc-${remote.id}:`,
    '  <<: *svc',
    `  container_name: buswatch-svc-${remote.id}`,
    '  environment:',
    '    <<: *svc-env',
    `    BUSWATCH_APP: svc-${remote.id}`,
    `    PORT: "${svcPort(remote)}"`,
    `    BUSWATCH_HEALTH_PATH: ${remote.id}/config`,
    ...(EXTRA[remote.id]?.env ?? []).map((line) => `    ${line}`),
    ...(EXTRA[remote.id]?.ports?.length ? ['  ports:', ...EXTRA[remote.id].ports.map((port) => `    - "${port}"`)] : []),
    '',
  )
}
for (const remote of remotes) {
  services.push(
    `buswatch-mfe-${remote.id}:`,
    '  <<: *mfe',
    `  build: { context: ., dockerfile: docker/Dockerfile.web, args: { MODE: remote, APP: mfe-${remote.id} } }`,
    `  image: buswatch-mfe-${remote.id}:local`,
    `  container_name: buswatch-mfe-${remote.id}`,
    '',
  )
}
services.push(
  'buswatch-edge:',
  '  image: nginx:1.29-alpine',
  '  container_name: buswatch-edge',
  '  ports:',
  '    - "${BUSWATCH_EDGE_PORT:-8080}:80"',
  '  volumes:',
  '    - ./docker/nginx.edge.conf:/etc/nginx/conf.d/default.conf:ro',
  '  depends_on:',
  '    - buswatch-shell',
  ...remotes.flatMap((remote) => [`    - buswatch-svc-${remote.id}`, `    - buswatch-mfe-${remote.id}`]),
  '  networks:',
  '    - buswatch-net',
  '  restart: unless-stopped',
)
rewrite('docker-compose.split.yml', services, '  ')

// docker/nginx.edge.conf: locations por módulo (dentro de "server {").
const proxy = (target) => [
  `proxy_pass ${target};`,
  'proxy_http_version 1.1;',
  'proxy_set_header Host $http_host;',
  'proxy_set_header X-Forwarded-Host $http_host;',
  'proxy_set_header X-Forwarded-Proto $scheme;',
  'proxy_buffering off;',
  'proxy_read_timeout 1h;',
].map((line) => `  ${line}`)
const locations = []
for (const remote of remotes) {
  locations.push(`location /api/${remote.id}/ {`, `  set $svc http://buswatch-svc-${remote.id}:${svcPort(remote)};`, ...proxy('$svc'), '}', '')
  locations.push(`location /remotes/${remote.id}/ {`, `  set $mfe http://buswatch-mfe-${remote.id};`, '  rewrite ^/remotes/[^/]+/(.*)$ /$1 break;', '  proxy_pass $mfe;', '}', '')
}
for (const [path, id] of NATIVE) locations.push(`location ${path} {`, `  set $svc http://buswatch-svc-${id}:${portOf(id)};`, ...proxy('$svc'), '}', '')
rewrite('docker/nginx.edge.conf', locations, '  ', '}\n')

console.log(`Generated the split deployment for ${remotes.length} modules`)
