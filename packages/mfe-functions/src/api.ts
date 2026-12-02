import { apiFetch } from '@buswatch/shared-sdk'

/** Host de Functions registrado por el usuario (persistido en buswatch.functions.hosts). */
export interface FunctionHost {
  id: string
  name: string
  host: string
  port: number
  masterKey?: string
  /** Contenedor Docker del host, si la Function App corre en contenedor. */
  containerName?: string
}

export type TriggerKind = 'Timer' | 'HTTP' | 'ServiceBus' | 'Blob' | 'Queue' | 'EventGrid' | 'EventHub' | 'CosmosDB' | 'Other'

export interface FunctionBinding {
  name?: string
  type: string
  direction?: string
  [key: string]: unknown
}

export interface FunctionSummary {
  name: string
  language?: string
  isDisabled: boolean
  trigger: TriggerKind
  triggerType?: string
  bindings: FunctionBinding[]
  details: {
    schedule?: string
    queueName?: string
    topicName?: string
    subscriptionName?: string
    connection?: string
    path?: string
    container?: string
    route?: string
    methods?: string[]
    authLevel?: string
  }
  invokeUrlTemplate?: string
}

export interface HostStatus {
  status: 'Running' | 'Offline' | 'Error'
  state?: string
  version?: string
  processUptime?: number
  latencyMs: number
  error?: string
  hint?: string
  /** Set client-side: the last Running sample is shown while the host misses a few polls in a row. */
  degraded?: string
}

export interface InvocationResult {
  statusCode: number
  statusText: string
  durationMs: number
  headers: Record<string, string>
  body: unknown
  bodyKind: 'json' | 'text' | 'empty'
  size: number
  error?: string
}

export interface FunctionsConfig {
  requestTimeoutMs: number
  statusPollMs: number
}

const BASE = '/api/functions'

function target(host: FunctionHost) {
  return { host: host.host, port: host.port, ...(host.masterKey ? { masterKey: host.masterKey } : {}) }
}

const post = <T>(path: string, body: unknown) => apiFetch<T>(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) })

export const functionsApi = {
  status: (host: FunctionHost) => post<HostStatus>('/host/status', target(host)),
  list: (host: FunctionHost) => post<FunctionSummary[]>('/host/functions', target(host)),
  invokeAdmin: (host: FunctionHost, functionName: string, input: string) =>
    post<InvocationResult>('/invoke/admin', { ...target(host), functionName, input }),
  invokeHttp: (host: FunctionHost, method: string, path: string, headers: Record<string, string>, body?: string) =>
    post<InvocationResult>('/invoke/http', { ...target(host), method, path, headers, ...(body ? { body } : {}) }),
  startContainer: (containerName: string) => post<{ id: string; name: string; state: string }>('/host/start-container', { containerName }),
}

export const HOSTS_KEY = 'buswatch.functions.hosts'

export const DEFAULT_HOSTS: FunctionHost[] = [{ id: 'local-7071', name: 'Core Tools', host: 'localhost', port: 7071 }]

/** Etiqueta y tono de cada tipo de trigger. */
export const TRIGGER_TONE: Record<TriggerKind, 'ok' | 'warn' | 'act' | 'neutral' | 'danger'> = {
  Timer: 'warn',
  HTTP: 'ok',
  ServiceBus: 'act',
  Blob: 'act',
  Queue: 'act',
  EventGrid: 'neutral',
  EventHub: 'neutral',
  CosmosDB: 'neutral',
  Other: 'neutral',
}

export function hostLabel(host: FunctionHost) {
  return `${host.host}:${host.port}`
}


// ── Function Apps locales por ruta (el backend las compila, levanta y vigila) ──

export type LocalRuntime = 'java-maven' | 'node' | 'dotnet' | 'python' | 'other'
export type LocalStatus = 'stopped' | 'building' | 'starting' | 'running' | 'crashed'

export interface LocalApp {
  id: string
  name: string
  path: string
  runtime: LocalRuntime
  port: number
  env: Record<string, string>
  createdAt: string
  status: LocalStatus
  detail: string
  pid?: number
  startedAt?: string
  exitCode?: number | null
  scriptRoot?: string
  hasLocalSettings: boolean
}

export type SettingSource = 'default' | 'identity' | 'local.settings' | 'override'

export interface EffectiveSetting {
  name: string
  value: string
  source: SettingSource
  /** Sources this value hides. */
  shadows: SettingSource[]
  keyVault?: { secret: string; version?: string }
}

export interface AppSettingsView {
  localSettings: { path: string; exists: boolean; error?: string }
  settings: EffectiveSetting[]
  /** Effective values without the Buswatch overrides. */
  base: EffectiveSetting[]
  notes: string[]
}

const LOCAL = '/api/functions/apps'

export const localAppsApi = {
  list: () => apiFetch<LocalApp[]>(LOCAL),
  detect: (path: string) => apiFetch<{ path: string; runtime: LocalRuntime; name: string }>(`${LOCAL}/detect`, { method: 'POST', body: JSON.stringify({ path }) }),
  create: (input: { path: string; name?: string; port?: number }) => apiFetch<LocalApp>(LOCAL, { method: 'POST', body: JSON.stringify(input) }),
  update: (id: string, input: { name?: string; port?: number; env?: Record<string, string> }) => apiFetch<LocalApp>(`${LOCAL}/${id}`, { method: 'PUT', body: JSON.stringify(input) }),
  remove: (id: string) => apiFetch<{ ok: boolean }>(`${LOCAL}/${id}`, { method: 'DELETE' }),
  start: (id: string, build = false) => apiFetch<LocalApp>(`${LOCAL}/${id}/start`, { method: 'POST', body: JSON.stringify({ build }) }),
  stop: (id: string) => apiFetch<LocalApp>(`${LOCAL}/${id}/stop`, { method: 'POST' }),
  restart: (id: string, build = false) => apiFetch<LocalApp>(`${LOCAL}/${id}/restart`, { method: 'POST', body: JSON.stringify({ build }) }),
  logs: (id: string) => apiFetch<{ lines: string[] }>(`${LOCAL}/${id}/logs`),
  clearLogs: (id: string) => apiFetch<{ ok: boolean }>(`${LOCAL}/${id}/logs`, { method: 'DELETE' }),
  settings: (id: string) => apiFetch<AppSettingsView>(`${LOCAL}/${id}/settings`),
  secrets: () => apiFetch<string[]>('/api/functions/keyvault/secrets'),
}

/** Una app local se presenta como host (id app:<id>) para reutilizar funciones, Trigger now y el runner. */
export const LOCAL_PREFIX = 'app:'

export function localHost(app: LocalApp): FunctionHost {
  return { id: `${LOCAL_PREFIX}${app.id}`, name: app.name, host: 'localhost', port: app.port }
}

export const RUNTIME_LABEL: Record<LocalRuntime, string> = { 'java-maven': 'Java · Maven', node: 'Node', dotnet: '.NET', python: 'Python', other: 'Functions' }

export const STATUS_TONE: Record<LocalStatus, 'ok' | 'warn' | 'act' | 'neutral' | 'danger'> = {
  running: 'ok',
  starting: 'act',
  building: 'warn',
  crashed: 'danger',
  stopped: 'neutral',
}
