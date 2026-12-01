// Utilidades compartidas por docker.mjs y dev.mjs.
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const root = resolve(import.meta.dirname, '..')

/** Variables de .env.docker (si existe). No pisan las que ya estén en el entorno. */
export function dockerEnv() {
  const file = resolve(root, '.env.docker')
  const values = {}
  if (existsSync(file)) {
    for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#') || !line.includes('=')) continue
      const index = line.indexOf('=')
      values[line.slice(0, index).trim()] = line.slice(index + 1).trim().replace(/^(['"])(.*)\1$/, '$2')
    }
  }
  // La topología propia de Service Bus si existe; si no, docker-compose usa config.example.json.
  if (!values.SERVICEBUS_CONFIG_FILE && existsSync(resolve(root, 'config.json'))) values.SERVICEBUS_CONFIG_FILE = './config.json'
  return { ...values, ...process.env }
}

/**
 * La topología de Service Bus vive en config.json (ignorado por git): el emulador la lee al arrancar y Buswatch
 * escribe ahí cada cola, topic o suscripción que se crea o borra desde la UI. En un clon nuevo se copia de
 * config.example.json, así el ejemplo versionado nunca se modifica.
 */
export function ensureTopologyFile() {
  const target = resolve(root, 'config.json')
  if (existsSync(target)) return false
  copyFileSync(resolve(root, 'config.example.json'), target)
  return true
}
