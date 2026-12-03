import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import { loadRemote, registerRemotes } from '@module-federation/runtime'
import { LOCAL_REMOTES } from './localRemotes'
import { REMOTES, devRemoteEntry, type BuswatchRemoteProps, type RemoteDefinition, type RemoteId, type WorkspaceConfig } from '@buswatch/shared-sdk'

export type RemoteOverrides = WorkspaceConfig['remotes']
export type EntrySource = 'override' | 'config' | 'default' | 'bundled'

/** pnpm dev:federated / build federado: los módulos se cargan por Module Federation. */
export const FEDERATED = import.meta.env.VITE_BUSWATCH_FEDERATED === 'true'

/**
 * remotes.config.json (opcional, junto al index.html del shell) fija las URLs de remoteEntry de un
 * despliegue: { "service-bus": "/remotes/service-bus/remoteEntry.js", ... }. Sin él se usa el
 * puerto de desarrollo de cada remote en el mismo host que el shell.
 */
let deploymentConfig: Partial<Record<RemoteId, string>> = {}

export async function loadDeploymentConfig(): Promise<void> {
  if (!FEDERATED) return
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}remotes.config.json`, { cache: 'no-store' })
    // El servidor de desarrollo responde index.html a rutas inexistentes: solo vale JSON.
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return
    deploymentConfig = (await response.json()) as Partial<Record<RemoteId, string>>
  } catch {
    deploymentConfig = {}
  }
}

export function resolveEntry(remote: RemoteDefinition, overrides: RemoteOverrides): { url: string; source: EntrySource } {
  if (!FEDERATED) return { url: remote.packageName, source: 'bundled' }
  const override = overrides[remote.id]?.url
  if (override) return { url: new URL(override, window.location.href).href, source: 'override' }
  const configured = deploymentConfig[remote.id]
  if (configured) return { url: new URL(configured, window.location.href).href, source: 'config' }
  return { url: devRemoteEntry(remote, window.location.hostname), source: 'default' }
}

/** Registra (o re-registra) remotes en el runtime de Module Federation. force limpia la caché de carga. */
export function registerAll(overrides: RemoteOverrides, ids: RemoteId[] = REMOTES.map((remote) => remote.id), force = false) {
  if (!FEDERATED) return
  registerRemotes(
    REMOTES.filter((remote) => ids.includes(remote.id)).map((remote) => ({
      name: remote.federationName,
      entry: resolveEntry(remote, overrides).url,
      type: 'module' as const,
    })),
    { force },
  )
}

export async function loadRemoteApp(remote: RemoteDefinition): Promise<ComponentType<BuswatchRemoteProps>> {
  if (!FEDERATED) {
    const local = await LOCAL_REMOTES[remote.id]()
    if (!local.default) throw new Error(`${remote.packageName} does not export a default App`)
    return local.default
  }
  const module = await loadRemote<{ default: ComponentType<BuswatchRemoteProps> }>(`${remote.federationName}/App`)
  if (!module?.default) throw new Error(`${remote.packageName} does not expose a default component in ./App`)
  return module.default
}

export interface RemoteHealth {
  status: 'checking' | 'up' | 'down'
  /** Modo local: el módulo viaja dentro del bundle del shell (siempre disponible). */
  bundled?: boolean
  latencyMs?: number
  checkedAt?: number
  error?: string
}

const POLL_MS = 10_000

async function probe(url: string): Promise<RemoteHealth> {
  if (!FEDERATED) return { status: 'up', bundled: true, latencyMs: 0, checkedAt: Date.now() }
  const started = performance.now()
  try {
    // no-cors: basta con saber si el servidor responde; la respuesta es opaca y no hace falta leerla.
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(3000) })
    return { status: 'up', latencyMs: Math.round(performance.now() - started), checkedAt: Date.now() }
  } catch (error) {
    return {
      status: 'down',
      checkedAt: Date.now(),
      error: error instanceof Error && error.name === 'TimeoutError' ? 'Timed out after 3 s' : 'Connection refused',
    }
  }
}

/** Sondea el remoteEntry.js de cada remote cada 10 s. */
export function useRemoteHealth(entries: Record<RemoteId, string>) {
  const [health, setHealth] = useState<Record<RemoteId, RemoteHealth>>(
    () => Object.fromEntries(REMOTES.map((remote) => [remote.id, { status: 'checking' }])) as Record<RemoteId, RemoteHealth>,
  )
  const entriesRef = useRef(entries)
  entriesRef.current = entries

  const check = useCallback(async (ids: RemoteId[] = REMOTES.map((remote) => remote.id)) => {
    const results = await Promise.all(ids.map(async (id) => [id, await probe(entriesRef.current[id])] as const))
    setHealth((previous) => ({ ...previous, ...Object.fromEntries(results) }))
    return Object.fromEntries(results) as Partial<Record<RemoteId, RemoteHealth>>
  }, [])

  const entriesKey = Object.values(entries).join('|')
  useEffect(() => {
    void check()
    const timer = window.setInterval(() => void check(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [check, entriesKey])

  return { health, check }
}
