import { REMOTES } from './registry'
import { STORAGE_PREFIX } from './storage'
import type { RemoteId, WorkspaceConfig } from './types'

/** Clave donde el shell guarda las URLs de remoteEntry sobrescritas. */
export const REMOTE_OVERRIDES_KEY = `${STORAGE_PREFIX}shell.remoteOverrides`

function storageKeys(): string[] {
  const keys: string[] = []
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index)
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key)
    }
  } catch {
    // Sin almacenamiento: workspace vacío.
  }
  return keys.sort()
}

export function exportWorkspace(): WorkspaceConfig {
  const storage: Record<string, unknown> = {}
  let remotes: WorkspaceConfig['remotes'] = {}
  for (const key of storageKeys()) {
    const raw = window.localStorage.getItem(key)
    if (raw === null) continue
    let value: unknown
    try {
      value = JSON.parse(raw)
    } catch {
      value = raw
    }
    if (key === REMOTE_OVERRIDES_KEY) remotes = value as WorkspaceConfig['remotes']
    else storage[key] = value
  }
  return { kind: 'buswatch-workspace', version: 1, exportedAt: new Date().toISOString(), remotes, storage }
}

export function downloadWorkspace(config: WorkspaceConfig = exportWorkspace()): void {
  const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'buswatch-workspace.json'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/** Valida un buswatch-workspace.json. Lanza un Error con el motivo si no es válido. */
export function parseWorkspace(text: string): WorkspaceConfig {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('The file is not valid JSON')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The workspace must be a JSON object')
  const config = data as Partial<WorkspaceConfig>
  if (config.kind !== 'buswatch-workspace') throw new Error('Not a Buswatch workspace (missing "kind": "buswatch-workspace")')
  if (config.version !== 1) throw new Error(`Unsupported workspace version ${String(config.version)}`)
  if (!config.storage || typeof config.storage !== 'object' || Array.isArray(config.storage)) {
    throw new Error('"storage" must be an object')
  }
  for (const key of Object.keys(config.storage)) {
    if (!key.startsWith(STORAGE_PREFIX)) throw new Error(`Storage key "${key}" must start with "${STORAGE_PREFIX}"`)
  }
  const remotes = config.remotes ?? {}
  if (typeof remotes !== 'object' || Array.isArray(remotes)) throw new Error('"remotes" must be an object')
  for (const [id, override] of Object.entries(remotes)) {
    if (!REMOTES.some((remote) => remote.id === id)) throw new Error(`Unknown remote "${id}"`)
    const url = (override as { url?: unknown })?.url
    if (typeof url !== 'string') throw new Error(`remotes.${id}.url must be a string`)
    try {
      new URL(url, window.location.href)
    } catch {
      throw new Error(`remotes.${id}.url is not a valid URL`)
    }
  }
  return {
    kind: 'buswatch-workspace',
    version: 1,
    exportedAt: typeof config.exportedAt === 'string' ? config.exportedAt : new Date().toISOString(),
    remotes: remotes as Partial<Record<RemoteId, { url: string }>>,
    storage: config.storage,
  }
}

/**
 * Reemplaza el estado local por el del workspace: borra las claves buswatch.* actuales y escribe
 * las importadas. Devuelve las claves afectadas (borradas o escritas) para notificar a los módulos.
 */
export function applyWorkspace(config: WorkspaceConfig): string[] {
  const previous = storageKeys()
  for (const key of previous) window.localStorage.removeItem(key)
  for (const [key, value] of Object.entries(config.storage)) {
    window.localStorage.setItem(key, JSON.stringify(value))
  }
  if (Object.keys(config.remotes).length) {
    window.localStorage.setItem(REMOTE_OVERRIDES_KEY, JSON.stringify(config.remotes))
  }
  return [...new Set([...previous, ...Object.keys(config.storage), REMOTE_OVERRIDES_KEY])]
}
