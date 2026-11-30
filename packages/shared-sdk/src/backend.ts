import { apiFetch } from './format'

/** Respuesta de GET/POST/DELETE /api/<modulo>/config (HotConfigService del backend). */
export interface HotConfigSnapshot<T = Record<string, unknown>> {
  module: string
  config: T
  source: 'file' | 'defaults'
  file: string
  updatedAt?: string
  defaults: T
}

/** Cliente de la configuración en caliente de un módulo: base = /api/<modulo>. */
export function hotConfigApi<T = Record<string, unknown>>(base: string) {
  return {
    get: () => apiFetch<HotConfigSnapshot<T>>(`${base}/config`),
    update: (patch: Partial<T>) => apiFetch<HotConfigSnapshot<T>>(`${base}/config`, { method: 'POST', body: JSON.stringify(patch) }),
    reset: () => apiFetch<HotConfigSnapshot<T>>(`${base}/config`, { method: 'DELETE' }),
  }
}

export type InfraService = 'service-bus' | 'storage'

export interface EnsureServiceResult {
  service: string
  status: 'already-running' | 'started' | 'created'
  strategy: 'probe' | 'docker' | 'compose'
  containers: Array<{ containerName: string; status: string; containerId?: string }>
  elapsedMs: number
  compose?: { command: string; exitCode: number; output: string[] }
}

/** POST /api/infra/ensure-service: levanta en segundo plano la infraestructura de un módulo. */
export function ensureService(service: InfraService) {
  return apiFetch<EnsureServiceResult>('/api/infra/ensure-service', { method: 'POST', body: JSON.stringify({ service }) })
}
