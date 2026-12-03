import definitions from '../remotes.json'
import type { RemoteCategory, RemoteDefinition, RemoteId } from './types'

export const REMOTES = definitions as RemoteDefinition[]

export const CATEGORIES: Array<{ id: RemoteCategory; title: string }> = [
  { id: 'core', title: 'Core Cloud' },
  { id: 'ops', title: 'Ops & Security' },
  { id: 'data', title: 'Data & Infra' },
]

export function getRemote(id: RemoteId): RemoteDefinition {
  const remote = REMOTES.find((item) => item.id === id)
  if (!remote) throw new Error(`Unknown Buswatch remote "${id}"`)
  return remote
}

export function remoteByRoute(pathname: string): RemoteDefinition | undefined {
  return REMOTES.find((remote) => pathname === remote.route || pathname.startsWith(`${remote.route}/`))
}

export function isRemoteId(value: string): value is RemoteId {
  return REMOTES.some((remote) => remote.id === value)
}

/** URL por defecto del remoteEntry en desarrollo: cada remote en su puerto. */
export function devRemoteEntry(remote: RemoteDefinition, hostname = 'localhost'): string {
  return `http://${hostname}:${remote.port}/remoteEntry.js`
}

/** Comando para levantar un remote apagado. */
export function devCommand(remote: RemoteDefinition): string {
  return `pnpm --filter ${remote.packageName} dev`
}
