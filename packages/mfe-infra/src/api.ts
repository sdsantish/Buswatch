import { apiFetch } from '@buswatch/shared-sdk'

export interface Daemon {
  reachable: boolean
  transport: 'api' | 'cli' | null
  version?: string
  endpoint: string
  error?: string
}

export interface PortBinding {
  ip?: string
  privatePort: number
  publicPort?: number
  type: string
}

export interface Container {
  id: string
  name: string
  image: string
  state: string
  status: string
  health?: 'healthy' | 'unhealthy' | 'starting'
  stack: string | null
  service?: string
  ports: PortBinding[]
  createdAt: string
}

export interface Stats {
  id: string
  name: string
  cpuPercent: number
  memoryBytes: number
  memoryLimitBytes: number
  memoryPercent: number
}

export interface Inspect {
  id: string
  name: string
  image: string
  created: string
  startedAt: string
  finishedAt: string
  state: string
  exitCode: number
  restartCount: number
  health: { status: string; failingStreak: number; lastOutput: string } | null
  command: string
  env: Array<{ key: string; value: string }>
  networks: Array<{ name: string; ip: string | null; gateway: string | null; mac: string | null; aliases: string[] }>
  mounts: Array<{ type: string; source: string; destination: string; readOnly: boolean }>
  labels: Record<string, string>
}

const enc = encodeURIComponent

export const infraApi = {
  daemon: () => apiFetch<Daemon>('/api/infra/docker'),
  containers: () => apiFetch<Container[]>('/api/infra/containers'),
  stats: () => apiFetch<Stats[]>('/api/infra/stats'),
  logs: (id: string, tail = 200) => apiFetch<{ lines: string[]; transport: string }>(`/api/infra/containers/${enc(id)}/logs?tail=${tail}`),
  inspect: (id: string) => apiFetch<Inspect>(`/api/infra/containers/${enc(id)}/inspect`),
  action: (id: string, action: 'start' | 'stop' | 'restart') => apiFetch<{ id: string; name: string; state: string }>(`/api/infra/containers/${enc(id)}/${action}`, { method: 'POST' }),
}

export const STANDALONE = '__standalone__'

/** Variables que se enmascaran hasta revelarlas. */
export const SENSITIVE = /pass|secret|key|token|credential|connection|pwd/i

export type StateFilter = 'all' | 'running' | 'stopped'

export function isRunning(container: Container) {
  return container.state === 'running'
}

export function tone(container: Container): 'up' | 'down' | 'warn' | 'idle' {
  if (container.state === 'dead' || container.health === 'unhealthy') return 'down'
  if (container.state === 'restarting' || container.state === 'paused' || container.health === 'starting') return 'warn'
  if (container.state === 'running') return 'up'
  return 'idle'
}
