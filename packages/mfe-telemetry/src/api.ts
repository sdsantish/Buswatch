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
  /** Who sent it: the Buswatch app (per-app ingestion route), the SDK role name, or "anonymous". */
  source?: string
  sourceFrom?: SourceFrom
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

export type SourceFrom = 'endpoint' | 'role' | 'anonymous'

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

/** Sender of items that don't say who they are (no Buswatch route, no role name or an OpenTelemetry placeholder). */
export const ANONYMOUS = 'anonymous'

const PLACEHOLDER_ROLE = /^(\[[^\]]*\]\/)?unknown_service(:.*)?$/i

/** Sender of an item, as the receiver attributed it (src/telemetry/source.ts in svc-telemetry). */
export function roleOf(item: TelemetryItem) {
  if (item.source) return item.source
  const role = item.roleName?.trim()
  return role && !PLACEHOLDER_ROLE.test(role) ? role : ANONYMOUS
}

export const SOURCE_ORIGIN: Record<SourceFrom, string> = {
  endpoint: 'Buswatch app (its own ingestion endpoint)',
  role: 'SDK role name (ai.cloud.role / service.name)',
  anonymous: 'Not identified',
}

export type GroupBy = 'none' | 'service' | 'operation'

export interface TelemetryGroup {
  key: string
  label: string
  items: TelemetryItem[]
  failures: number
  services: string[]
  /** Latest item time (ms). */
  lastAt: number
  operationId?: string
}

/** Groups in the order their newest item appears in `items` (already sorted). */
export function groupItems(items: TelemetryItem[], by: Exclude<GroupBy, 'none'>): TelemetryGroup[] {
  const groups = new Map<string, TelemetryGroup>()
  for (const item of items) {
    const key = by === 'service' ? roleOf(item) : (item.operationId ?? '')
    let group = groups.get(key)
    if (!group) {
      group = { key, label: by === 'service' ? key : '', items: [], failures: 0, services: [], lastAt: 0, operationId: by === 'operation' && key ? key : undefined }
      groups.set(key, group)
    }
    group.items.push(item)
    if (isFailure(item)) group.failures += 1
    const service = roleOf(item)
    if (!group.services.includes(service)) group.services.push(service)
    group.lastAt = Math.max(group.lastAt, Date.parse(item.time) || 0)
    if (by === 'operation' && !group.label && item.operationName) group.label = item.operationName
  }
  for (const group of groups.values()) if (by === 'operation' && !group.label) group.label = group.key ? (group.items.find((item) => item.kind === 'request')?.summary ?? group.items[group.items.length - 1].summary) : 'No operation'
  return [...groups.values()]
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
  const haystack = [item.summary, item.message, item.operationId, item.operationName, item.target, item.data, item.url, item.name, item.roleName, item.source, ...(item.exceptions?.map((exception) => exception.typeName) ?? [])]
  return haystack.some((value) => value?.toLowerCase().includes(query))
}
