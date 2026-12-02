import { apiFetch } from '@buswatch/shared-sdk'

/** Espejo de TelemetryItem de svc-telemetry (src/telemetry/envelope.ts). */
export type TelemetryKind = 'trace' | 'exception' | 'dependency' | 'request' | 'event' | 'metric' | 'pageview' | 'availability' | 'other'

export interface TelemetryException {
  typeName?: string
  message?: string
  stack?: string
  outerId?: string
}

export interface TelemetryItem {
  id: string
  receivedAt: string
  time: string
  kind: TelemetryKind
  envelopeName: string
  baseType?: string
  iKey?: string
  roleName?: string
  roleInstance?: string
  operationId?: string
  parentId?: string
  operationName?: string
  sdkVersion?: string
  severity?: number
  summary: string
  message?: string
  exceptions?: TelemetryException[]
  name?: string
  dependencyType?: string
  target?: string
  data?: string
  url?: string
  durationMs?: number
  resultCode?: string
  success?: boolean
  itemId?: string
  properties: Record<string, string>
  measurements?: Record<string, number>
  metrics?: Array<{ name: string; value: number; count?: number }>
  tags: Record<string, string>
  raw: unknown
}

export interface Receiver {
  ingestionEndpoint: string
  trackUrl: string
  connectionString: string
  /** Base URL for OTEL_EXPORTER_OTLP_ENDPOINT (http/protobuf or http/json); the exporters add /v1/traces and /v1/logs. */
  otlpEndpoint?: string
  stats: { accepted: number; evicted: number; rejected: number; batches: number; lastBatchAt?: string; bufferSize: number; buffered: number }
}

export interface TelemetryConfig {
  bufferSize: number
  instrumentationKey: string
  publicBaseUrl: string
}

export const telemetryApi = {
  events: () => apiFetch<TelemetryItem[]>('/api/telemetry/events'),
  clear: () => apiFetch<{ removed: number }>('/api/telemetry/events', { method: 'DELETE' }),
  receiver: () => apiFetch<Receiver>('/api/telemetry/receiver'),
}

export const KINDS: Array<{ kind: TelemetryKind; label: string; singular: string; badge: string; className: string }> = [
  { kind: 'trace', label: 'Traces / Logs', singular: 'Trace', badge: 'TRACE', className: 'border-line bg-raised text-muted' },
  { kind: 'exception', label: 'Exceptions', singular: 'Exception', badge: 'EXC', className: 'border-danger-line bg-danger-soft text-[#FCA5A5]' },
  { kind: 'dependency', label: 'Dependencies', singular: 'Dependency', badge: 'DEP', className: 'border-act-line bg-act-soft text-[#93C5FD]' },
  { kind: 'request', label: 'Requests', singular: 'Request', badge: 'REQ', className: 'border-ok-line bg-ok-soft text-ok' },
  { kind: 'event', label: 'Custom Events', singular: 'Custom event', badge: 'EVT', className: 'border-warn-line bg-warn-soft text-warn' },
  { kind: 'metric', label: 'Metrics', singular: 'Metric', badge: 'MET', className: 'border-line bg-raised text-faint' },
  { kind: 'pageview', label: 'Page Views', singular: 'Page view', badge: 'PAGE', className: 'border-line bg-raised text-faint' },
  { kind: 'availability', label: 'Availability', singular: 'Availability test', badge: 'AVL', className: 'border-line bg-raised text-faint' },
  { kind: 'other', label: 'Other', singular: 'Telemetry', badge: 'OTHER', className: 'border-line bg-raised text-faint' },
]

export const KIND_META = Object.fromEntries(KINDS.map((meta) => [meta.kind, meta])) as Record<TelemetryKind, (typeof KINDS)[number]>

export const SEVERITIES = ['Verbose', 'Information', 'Warning', 'Error', 'Critical'] as const

/** Items sin roleName se agrupan bajo esta etiqueta (no es un nombre inventado: es la ausencia). */
export const NO_ROLE = '(no role name)'

export function roleOf(item: TelemetryItem) {
  return item.roleName ?? NO_ROLE
}

export function formatDuration(ms?: number) {
  if (ms === undefined) return undefined
  if (ms < 1) return `${ms.toFixed(2)} ms`
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`
}

/** Item "fallido": excepción, success=false o resultCode >= 400. */
export function isFailure(item: TelemetryItem) {
  if (item.kind === 'exception') return true
  if (item.success === false) return true
  const code = Number(item.resultCode)
  return Number.isFinite(code) && code >= 400
}

export function matchesText(item: TelemetryItem, query: string) {
  if (!query) return true
  const haystack = [item.summary, item.message, item.operationId, item.operationName, item.target, item.data, item.url, item.name, item.roleName, ...(item.exceptions?.map((exception) => exception.typeName) ?? [])]
  return haystack.some((value) => value?.toLowerCase().includes(query))
}
