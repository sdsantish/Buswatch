/**
 * Servicio del módulo Storage: todo el acceso a Azurite pasa por aquí. Habla con svc-storage
 * (/api/storage, vía el proxy /api del shell o del remote), que usa @azure/storage-blob en el
 * servidor: así no hay problemas de CORS ni credenciales en el navegador, y las subidas y
 * descargas viajan en streaming.
 */
import { apiFetch, type EnsureServiceResult } from '@buswatch/shared-sdk'

export type PublicAccess = 'private' | 'blob' | 'container'

export interface Health {
  status: 'up' | 'down'
  latencyMs: number
  detail: string
  endpoint?: string
}

export interface ContainerSummary {
  name: string
  lastModified?: string
  publicAccess: PublicAccess
  blobCount: number
  blobCountCapped: boolean
}

export interface ContainerInfo {
  name: string
  url: string
  publicAccess: PublicAccess
  lastModified?: string
  etag?: string
}

export interface BlobSummary {
  name: string
  size: number
  lastModified?: string
  contentType?: string
}

export interface LevelPage {
  container: string
  prefix: string
  folders: string[]
  blobs: BlobSummary[]
  continuationToken?: string
}

export interface BlobProperties {
  name: string
  container: string
  url: string
  etag?: string
  contentType?: string
  contentLength: number
  contentMD5?: string
  blobType?: string
  accessTier?: string
  createdOn?: string
  lastModified?: string
  metadata: Record<string, string>
}

export interface UploadedBlob {
  name: string
  size: number
  contentType: string
}

const base = '/api/storage'
const containerPath = (container: string) => `${base}/containers/${encodeURIComponent(container)}`
const blobQuery = (name: string) => `name=${encodeURIComponent(name)}`
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

export const azuriteService = {
  status: () => apiFetch<Health>(`${base}/status`),
  ensureUp: () => apiFetch<EnsureServiceResult & { cors: { applied: boolean; error?: string } }>(`${base}/ensure-up`, { method: 'POST' }),

  containers: () => apiFetch<ContainerSummary[]>(`${base}/containers`),
  createContainer: (name: string, publicAccess: 'private' | 'blob') =>
    apiFetch<ContainerSummary>(`${base}/containers`, json('POST', { name, publicAccess })),
  deleteContainer: (name: string) => apiFetch<void>(containerPath(name), { method: 'DELETE' }),
  containerInfo: (name: string) => apiFetch<ContainerInfo>(containerPath(name)),

  /** Un nivel de la jerarquía virtual, paginado. */
  list: (container: string, prefix: string, cursor?: string, pageSize = 500) => {
    const query = new URLSearchParams({ prefix, pageSize: String(pageSize), ...(cursor ? { cursor } : {}) })
    return apiFetch<LevelPage>(`${containerPath(container)}/list?${query}`)
  },

  /** Subida multipart en streaming con progreso real (bytes enviados). */
  upload: (
    container: string,
    files: File[],
    options: { prefix?: string; replaceName?: string } = {},
    onProgress?: (sent: number, total: number) => void,
  ) =>
    new Promise<UploadedBlob[]>((resolve, reject) => {
      const form = new FormData()
      files.forEach((file) => form.append('files', file, file.name))
      const query = new URLSearchParams({
        ...(options.prefix ? { prefix: options.prefix } : {}),
        ...(options.replaceName ? { name: options.replaceName } : {}),
      })
      const request = new XMLHttpRequest()
      request.open('POST', `${containerPath(container)}/blobs${query.size ? `?${query}` : ''}`)
      request.upload.onprogress = (event) => event.lengthComputable && onProgress?.(event.loaded, event.total)
      request.onload = () => {
        const body = (() => {
          try {
            return JSON.parse(request.responseText) as { uploaded?: UploadedBlob[]; message?: string | string[] }
          } catch {
            return {}
          }
        })()
        if (request.status >= 200 && request.status < 300 && body.uploaded) resolve(body.uploaded)
        else reject(new Error(Array.isArray(body.message) ? body.message.join(', ') : body.message ?? `Upload failed (${request.status})`))
      }
      request.onerror = () => reject(new Error('Network error during upload'))
      request.send(form)
    }),

  createText: (container: string, name: string, content: string, contentType: string) =>
    apiFetch<{ name: string; size: number }>(`${containerPath(container)}/blob/text`, json('POST', { name, content, contentType })),
  deleteBlobs: (container: string, names: string[]) =>
    apiFetch<{ deleted: string[]; failed: Array<{ name: string; error: string }> }>(`${containerPath(container)}/blobs/delete`, json('POST', { names })),
  remove: (container: string, name: string) => apiFetch<void>(`${containerPath(container)}/blob?${blobQuery(name)}`, { method: 'DELETE' }),

  properties: (container: string, name: string) => apiFetch<BlobProperties>(`${containerPath(container)}/blob/properties?${blobQuery(name)}`),
  setMetadata: (container: string, name: string, metadata: Record<string, string>) =>
    apiFetch<BlobProperties>(`${containerPath(container)}/blob/metadata?${blobQuery(name)}`, json('PUT', { metadata })),
  headBytes: (container: string, name: string, count = 256) =>
    apiFetch<{ base64: string; total: number; read: number }>(`${containerPath(container)}/blob/bytes?${blobQuery(name)}&count=${count}`),
  sasUrl: (container: string, name: string) =>
    apiFetch<{ url: string; expiresOn: string }>(`${containerPath(container)}/blob/url?${blobQuery(name)}`),
  contentUrl: (container: string, name: string, download = false) =>
    `${containerPath(container)}/blob?${blobQuery(name)}${download ? '&download=1' : ''}`,
}

export type BlobKind = 'json' | 'csv' | 'text' | 'image' | 'binary'
export type KindFilter = 'all' | 'json' | 'text' | 'image' | 'other'

const TEXT_EXTENSIONS = /\.(txt|log|xml|md|ya?ml|ini|env|properties|html?|css|js|ts|sql|sh|ps1)$/i

export function blobKind(name: string, contentType = ''): BlobKind {
  if (contentType.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(name)) return 'image'
  if (/json/i.test(contentType) || /\.json$/i.test(name)) return 'json'
  if (/csv/i.test(contentType) || /\.(csv|tsv)$/i.test(name)) return 'csv'
  if (contentType.startsWith('text/') || /xml|yaml/.test(contentType) || TEXT_EXTENSIONS.test(name)) return 'text'
  return 'binary'
}

export function matchesKind(kind: BlobKind, filter: KindFilter): boolean {
  if (filter === 'all') return true
  if (filter === 'text') return kind === 'text' || kind === 'csv'
  if (filter === 'other') return kind === 'binary'
  return kind === filter
}

/** Reglas de nombres de contenedor de Azure. */
export function containerNameError(name: string): string | undefined {
  if (!name) return undefined
  if (name !== name.toLowerCase()) return 'Lowercase only'
  if (name.length < 3 || name.length > 63) return '3 to 63 characters'
  if (!/^(?!.*--)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name)) return 'Letters, digits and single hyphens; start and end with a letter or digit'
  return undefined
}

/** Claves de metadata válidas en Azure: identificadores (letras, dígitos, _; no empiezan por dígito). */
export const METADATA_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/

export interface ProxyLogEntry {
  id: string
  at: string
  service: 'blob' | 'queue'
  method: string
  path: string
  principal?: string
  resource: string
  action: string
  decision: 'allowed' | 'denied'
  status: number
  reason?: string
  role?: string
  durationMs: number
}

export interface ProxyEndpoint {
  listening: boolean
  error?: string
  url: string
}

export interface RbacProxyStatus {
  enabled: boolean
  blob: ProxyEndpoint
  queue: ProxyEndpoint
  identityUrl: string
  caPath: string
  log: ProxyLogEntry[]
}

/** HTTPS RBAC proxy in front of Azurite: Entra token + role assignments from Identity & Gateway. */
export const rbacProxyService = {
  status: () => apiFetch<RbacProxyStatus>(`${base}/rbac-proxy`),
  clearLog: () => apiFetch<{ ok: boolean }>(`${base}/rbac-proxy/log`, { method: 'DELETE' }),
  caUrl: `${base}/rbac-proxy/ca.pem`,
  /** Names of identities and app registrations, to show who called instead of a bare client_id. */
  principals: async () => {
    const state = await apiFetch<{ identities: Array<{ clientId: string; name: string }>; apps: Array<{ clientId: string; name: string }> }>('/api/gateway/state')
    return Object.fromEntries([...state.identities, ...state.apps].map((item) => [item.clientId, item.name])) as Record<string, string>
  },
}
