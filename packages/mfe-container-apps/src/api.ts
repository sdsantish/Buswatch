import { apiFetch } from '@buswatch/shared-sdk'

export type AppStatus = 'running' | 'degraded' | 'scaled-to-0' | 'provisioning' | 'failed'

export interface EnvVar {
  name: string
  value?: string
  /** Key Vault secret resolved when the revision starts. */
  secretRef?: string
}

export interface Ingress {
  enabled: boolean
  external: boolean
  targetPort: number
  hostPort?: number
}

export interface ProjectSource {
  path: string
  /** Relative Dockerfile, or @buswatch/quarkus-jvm / @buswatch/java-jar (generated outside the repo). */
  dockerfile: string
  prebuild?: string
  javaHome?: string
  /** Re-read on every deploy; the variables defined in the portal win over it. */
  envFile?: string
  /** Secrets file: values may be Key Vault secret URIs, resolved from Buswatch Key Vault. */
  secretsFile?: string
  javaRelease?: number
}

export interface DockerfileOption {
  id: string
  label: string
  prebuild: string
  note?: string
  port?: number
}

export interface ProjectInfo {
  path: string
  name: string
  kind: 'quarkus' | 'spring-boot' | 'maven' | 'node' | 'docker'
  javaRelease?: number
  dockerfiles: DockerfileOption[]
  recommended?: string
  envFiles: string[]
  envFile?: string
  secretsFile?: string
  jdks: Array<{ home: string; major: number; version: string }>
  javaHome?: string
  port?: number
}

export interface RevisionTemplate {
  source: 'image' | 'dockerfile' | 'project'
  project?: ProjectSource
  image?: string
  dockerfile?: string
  context?: string
  env: EnvVar[]
  ingress: Ingress
  resources: { memoryMb?: number; cpus?: number }
}

export interface Environment {
  name: string
  network: string
  apps: number
  createdAt: string
}

export interface AppSummary {
  name: string
  environment: string
  status: AppStatus
  provisioning?: { revision: string; phase: string }
  activeRevision?: string
  latestRevision?: { name: string; status: 'provisioning' | 'ready' | 'failed'; error?: string }
  replicas: { desired: number; running: number }
  image?: string
  ingress?: { external: boolean; url?: string; targetPort: number; listening?: boolean; requests?: number; errors?: number; lastError?: string; targets?: number }
  updatedAt: string
}

export interface Revision {
  name: string
  index: number
  template: RevisionTemplate
  image?: string
  status: 'provisioning' | 'ready' | 'failed'
  error?: string
  createdAt: string
  active: boolean
  replicas: number
}

export interface Replica {
  id: string
  name: string
  revision: string
  state: string
  status: string
  startedAt?: string
  exitCode?: number
  error?: string
  ip?: string
  hostPort?: number
  image: string
  restartCount?: number
  stats?: { cpuPercent: number; memoryMb: number }
}

export interface AppDetail extends AppSummary {
  totals: { cpuPercent: number; memoryMb: number }
  revisions: Revision[]
  containers: Replica[]
  deployLog: string[]
}

export interface Overview {
  environments: Environment[]
  apps: AppSummary[]
}

export interface WorkspaceState {
  environments: Array<{ name: string; createdAt: string }>
  apps: unknown[]
}

const BASE = '/api/container-apps'
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

export const acaApi = {
  status: () => apiFetch<{ status: 'up' | 'down'; docker?: string; detail?: string }>(`${BASE}/status`),
  overview: () => apiFetch<Overview>(BASE),
  detail: (name: string) => apiFetch<AppDetail>(`${BASE}/apps/${name}`),
  createEnvironment: (name: string) => apiFetch<Environment>(`${BASE}/environments`, json('POST', { name })),
  deleteEnvironment: (name: string) => apiFetch<void>(`${BASE}/environments/${name}`, json('DELETE')),
  createApp: (input: { name: string; environment: string; replicas: number; template: RevisionTemplate }) => apiFetch<AppSummary>(`${BASE}/apps`, json('POST', input)),
  createRevision: (name: string, template: RevisionTemplate) => apiFetch<Revision>(`${BASE}/apps/${name}/revisions`, json('POST', template)),
  activate: (name: string, revision: string) => apiFetch<Revision>(`${BASE}/apps/${name}/revisions/${revision}/activate`, json('POST')),
  scale: (name: string, replicas: number) => apiFetch<AppSummary>(`${BASE}/apps/${name}/scale`, json('POST', { replicas })),
  restart: (name: string) => apiFetch<{ ok: boolean }>(`${BASE}/apps/${name}/restart`, json('POST')),
  remove: (name: string) => apiFetch<void>(`${BASE}/apps/${name}`, json('DELETE')),
  detect: (path: string) => apiFetch<ProjectInfo>(`${BASE}/detect`, json('POST', { path })),
  images: () => apiFetch<string[]>(`${BASE}/images`),
  secrets: () => apiFetch<string[]>(`${BASE}/secrets`),
  state: () => apiFetch<WorkspaceState>(`${BASE}/state`),
  importState: (state: WorkspaceState) => apiFetch<Overview>(`${BASE}/state`, json('PUT', state)),
}

/** Copy of the definitions in the exportable workspace (buswatch-workspace.json). */
export const STATE_KEY = 'buswatch.container-apps.state'

export const STATUS_LABEL: Record<AppStatus, string> = {
  running: 'Running',
  degraded: 'Degraded',
  'scaled-to-0': 'Scaled to 0',
  provisioning: 'Provisioning',
  failed: 'Failed',
}

export const APP_NAME = /^[a-z][a-z0-9-]{0,30}[a-z0-9]$/

/** rev002 from app--rev002. */
export function shortRevision(name?: string): string {
  return name?.split('--').pop() ?? '—'
}

export function emptyTemplate(): RevisionTemplate {
  return { source: 'project', env: [], ingress: { enabled: true, external: true, targetPort: 8080 }, resources: {} }
}
