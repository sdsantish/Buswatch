/**
 * Cliente del módulo Service Bus: todo el acceso al backend (svc-service-bus / api-gateway,
 * /api/service-bus) pasa por aquí. Los componentes no hacen fetch ni abren sockets por su cuenta;
 * el live tail usa el cliente Socket.IO único del SDK (ver hooks/useLiveMessages).
 */
import { apiFetch, type EnsureServiceResult } from '@buswatch/shared-sdk'

/** "peek" no consume; "receive" recibe y elimina (Receive & Delete). */
export type ReadMode = 'peek' | 'receive'

export type EntityType = 'queue' | 'topic'
export type SubQueue = 'active' | 'deadLetter'

export interface Subscription {
  name: string
  requiresSession: boolean
  maxDeliveryCount?: number
}

export interface Entity {
  name: string
  type: EntityType
  requiresSession: boolean
  /** Ventana ISO-8601 (p. ej. PT5M) si la entidad tiene detección de duplicados. */
  duplicateDetectionWindow?: string
  subscriptions: Subscription[]
}

export interface Target {
  entityType: EntityType
  entityName: string
  subscriptionName?: string
}

export interface Message {
  messageId: string
  body: unknown
  bodyKind: 'json' | 'text' | 'binary'
  contentType?: string
  subject?: string
  correlationId?: string
  sessionId?: string
  enqueuedTimeUtc?: string
  sequenceNumber?: string
  deliveryCount?: number
  deadLetterReason?: string
  deadLetterErrorDescription?: string
  applicationProperties?: Record<string, unknown>
}

export interface PeekResult {
  messages: Message[]
  total: number
  capped: boolean
  fetchedAt?: string
}

export interface EntityStats extends Target {
  active: number | null
  deadLetter: number
  activeCapped: boolean
  deadLetterCapped: boolean
  error?: string
}

export interface Health {
  status: 'up' | 'down'
  latencyMs: number
  detail: string
  httpStatus?: number
}

export type PropertyValue = string | number | boolean

export interface OutgoingMessage {
  body: string
  contentType?: string
  messageId?: string
  correlationId?: string
  sessionId?: string
  subject?: string
  applicationProperties?: Record<string, PropertyValue>
}

export const targetKey = (target: Target) =>
  `${target.entityType}:${target.entityName}:${target.subscriptionName ?? ''}`

const post = <T,>(path: string, body: unknown) => apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) })

export const serviceBusClient = {
  entities: () => apiFetch<Entity[]>('/api/service-bus/entities'),
  stats: () => apiFetch<EntityStats[]>('/api/service-bus/stats'),
  health: () => apiFetch<Health>('/api/service-bus/health'),
  peek: (target: Target, subQueue: SubQueue, maxMessages: number) =>
    post<PeekResult>('/api/service-bus/messages/peek', { ...target, subQueue, maxMessages }),
  send: (target: Target, message: OutgoingMessage) =>
    post<{ messageId: string }>('/api/service-bus/messages/send', { ...target, ...message }),
  purge: (target: Target, subQueue: SubQueue) =>
    post<{ removed: number }>('/api/service-bus/messages/purge', { ...target, subQueue }),
  deleteMessage: (target: Target, subQueue: SubQueue, sequenceNumber: string, sessionId?: string) =>
    post<{ deleted: boolean; scanned: number }>('/api/service-bus/messages/delete', { ...target, subQueue, sequenceNumber, sessionId }),
  /** Receive & Delete: consume hasta maxMessages (los más antiguos primero). */
  receive: (target: Target, subQueue: SubQueue, maxMessages: number) =>
    post<{ received: number; messages: Message[] }>('/api/service-bus/messages/receive', { ...target, subQueue, maxMessages }),
  /** Spin Up Emulator: emulador + SQL en segundo plano y reconexión del pool AMQP. */
  ensureUp: () => post<EnsureServiceResult>('/api/service-bus/ensure-up', {}),
  pool: () => apiFetch<{ senders: number; peekReceivers: number }>('/api/service-bus/pool'),
  /** De dónde sale la topología: API de administración del emulador o, si no responde, su config.json. */
  topology: () => apiFetch<{ source: 'emulator' | 'config'; configPath: string }>('/api/service-bus/topology'),
  createQueue: (spec: EntitySpec) => post<TopologyChange>('/api/service-bus/queues', spec),
  createTopic: (spec: EntitySpec) => post<TopologyChange>('/api/service-bus/topics', spec),
  createSubscription: (topic: string, spec: EntitySpec) => post<TopologyChange>(`/api/service-bus/topics/${encodeURIComponent(topic)}/subscriptions`, spec),
  deleteEntity: (kind: TopologyKind, name: string, topic?: string) =>
    apiFetch<TopologyChange>(
      kind === 'queue'
        ? `/api/service-bus/queues/${encodeURIComponent(name)}`
        : kind === 'topic'
          ? `/api/service-bus/topics/${encodeURIComponent(name)}`
          : `/api/service-bus/topics/${encodeURIComponent(topic!)}/subscriptions/${encodeURIComponent(name)}`,
      { method: 'DELETE' },
    ),
}

export type TopologyKind = 'queue' | 'topic' | 'subscription'

/** Propiedades al crear (el emulador no permite editarlas después). */
export interface EntitySpec {
  name: string
  requiresSession?: boolean
  maxDeliveryCount?: number
  lockDuration?: string
  defaultMessageTimeToLive?: string
  requiresDuplicateDetection?: boolean
  duplicateDetectionHistoryTimeWindow?: string
  deadLetteringOnMessageExpiration?: boolean
  sqlFilter?: string
}

export interface TopologyChange {
  action: 'created' | 'deleted'
  kind: TopologyKind
  name: string
  topic?: string
  persisted: boolean
  persistError?: string
}

export interface BlobReference {
  container: string
  blob: string
  /** Dónde se encontró: ruta JSON o "application property <clave>". */
  source: string
}

const CONTAINER = '[a-z0-9](?:[a-z0-9]|-(?!-)){1,61}[a-z0-9]'
// Azurite (…:10000/devstoreaccount1/<container>/<blob>) o Azure (<cuenta>.blob.core.windows.net/<container>/<blob>).
const BLOB_URL = new RegExp(
  `https?://(?:[^/\\s"']+/devstoreaccount1|[a-z0-9]+\\.blob\\.core\\.windows\\.net)/(${CONTAINER})/([^\\s"'?#]+)`,
  'g',
)

/**
 * Referencias a blobs dentro de un mensaje, para navegar al módulo Storage:
 * URLs de blob en cualquier string, u objetos con { container, blob | blobName | blobPath }.
 */
export function findBlobReferences(message: Message): BlobReference[] {
  const found = new Map<string, BlobReference>()
  const add = (container: string, blob: string, source: string) => {
    const key = `${container}/${blob}`
    if (!found.has(key)) found.set(key, { container, blob: decodeURIComponent(blob), source })
  }
  const visit = (value: unknown, path: string) => {
    if (typeof value === 'string') {
      for (const match of value.matchAll(BLOB_URL)) add(match[1], match[2], path || 'body')
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`))
    } else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>
      const blob = record.blob ?? record.blobName ?? record.blobPath
      if (typeof record.container === 'string' && typeof blob === 'string' && new RegExp(`^${CONTAINER}$`).test(record.container)) {
        add(record.container, blob, path || 'body')
      }
      for (const [key, child] of Object.entries(record)) visit(child, path ? `${path}.${key}` : key)
    }
  }
  visit(message.body, '')
  for (const [key, value] of Object.entries(message.applicationProperties ?? {})) visit(value, `application property ${key}`)
  return [...found.values()]
}

/** Cuerpo de un mensaje recibido como texto listo para reenviar o editar. */
export function bodyAsText(message: Message): string {
  if (message.bodyKind === 'json') return JSON.stringify(message.body, null, 2)
  return String(message.body ?? '')
}

/** Vista previa de una línea del cuerpo. */
export function previewBody(body: unknown): string {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return (text ?? '').replace(/\s+/g, ' ').slice(0, 240)
}

/** Selección de destino codificada en los parámetros de deep-link del módulo. */
export function targetFromParams(params: Record<string, string>): Target | null {
  if (params.queue) return { entityType: 'queue', entityName: params.queue }
  if (params.topic && params.subscription) {
    return { entityType: 'topic', entityName: params.topic, subscriptionName: params.subscription }
  }
  return null
}

export function paramsFromTarget(target: Target | null, subQueue: SubQueue): Record<string, string> {
  if (!target) return {}
  const base: Record<string, string> =
    target.entityType === 'queue'
      ? { queue: target.entityName }
      : { topic: target.entityName, subscription: target.subscriptionName ?? '' }
  return subQueue === 'deadLetter' ? { ...base, subqueue: 'dlq' } : base
}
