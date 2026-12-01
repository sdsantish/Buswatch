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

