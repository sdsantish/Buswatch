import { apiFetch } from '@buswatch/shared-sdk'

export const MOCK_METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export const BODY_MODES = [
  { id: 'none', label: 'None' },
  { id: 'json', label: 'JSON' },
  { id: 'text', label: 'Text' },
  { id: 'xml', label: 'XML' },
  { id: 'urlencoded', label: 'Form (urlencoded)' },
] as const
export const STATUS_CODES = [200, 201, 202, 204, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504]

export interface Integration {
  id: string
  name: string
  namespace: string
  description?: string
  createdAt: string
}

export interface Scenario {
  id: string
  name: string
  status: number
  latencyMs: number
  mode: 'respond' | 'close'
  headers: Record<string, string>
  body: string
  /** Saved requests sent after the response; their templates see this request as {{request.*}}. */
  callbacks?: Callback[]
}

export interface Callback {
  requestId: string
  delayMs: number
}

export interface MockEndpoint {
  id: string
  integrationId: string
  method: (typeof MOCK_METHODS)[number]
  path: string
  scenarios: Scenario[]
  activeScenarioId: string
  createdAt: string
}

export interface KeyValue {
  key: string
  value: string
  enabled: boolean
  description?: string
}

export interface RequestAuth {
  type: 'none' | 'bearer' | 'basic' | 'apikey'
  token?: string
  username?: string
  password?: string
  key?: string
  value?: string
  addTo?: 'header' | 'query'
}

export interface HttpRequest {
  id: string
  integrationId: string
  name: string
  method: (typeof HTTP_METHODS)[number]
  url: string
  params: KeyValue[]
  headers: KeyValue[]
  auth: RequestAuth
  body: { mode: (typeof BODY_MODES)[number]['id']; raw: string; form: KeyValue[] }
  settings: { timeoutMs?: number; followRedirects: boolean; verifyTls: boolean }
  /** Folder of the integration that holds it; null = at the root. */
  folderId?: string | null
  /** Free notes (what it is for, where it lands…). */
  description?: string
  createdAt: string
}

export interface Folder {
  id: string
  integrationId: string
  name: string
  parentId: string | null
}

export interface Environment {
  id: string
  name: string
  variables: KeyValue[]
}

export interface SandboxState {
  integrations: Integration[]
  endpoints: MockEndpoint[]
  requests: HttpRequest[]
  folders: Folder[]
  environments: Environment[]
  activeEnvironmentId: string | null
}

export interface TrafficEntry {
  id: string
  at: string
  direction: 'inbound' | 'outbound'
  integrationId?: string
  namespace?: string
  method: string
  url: string
  status: number
  durationMs: number
  latencyMs?: number
  source?: string
  endpointId?: string
  requestId?: string
  environment?: string
  unresolved?: string[]
  curl?: string
  statusText?: string
  httpVersion?: string
  firstByteMs?: number
  sizeBytes?: number
  truncated?: boolean
  redirects?: string[]
  remoteAddress?: string
  error?: string
  requestHeaders: Record<string, string>
  requestBody?: string
  responseHeaders?: Record<string, string>
  responseBody?: string
}

export type EndpointInput = Omit<MockEndpoint, 'id' | 'createdAt'>
export type RequestInput = Omit<HttpRequest, 'id' | 'createdAt'>
export type EnvironmentInput = Omit<Environment, 'id'>
export type FolderInput = Omit<Folder, 'id'>

const BASE = '/api/sandbox'
const send = (method: string, payload?: unknown): RequestInit => ({ method, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) })

export const sandboxApi = {
  state: () => apiFetch<SandboxState & { mockBase: string }>(`${BASE}/state`),
  importState: (state: SandboxState) => apiFetch<SandboxState>(`${BASE}/state`, send('PUT', state)),
  createIntegration: (input: { name: string; namespace: string; description?: string }) => apiFetch<SandboxState>(`${BASE}/integrations`, send('POST', input)),
  deleteIntegration: (id: string) => apiFetch<SandboxState>(`${BASE}/integrations/${id}`, send('DELETE')),
  createEndpoint: (input: EndpointInput) => apiFetch<SandboxState>(`${BASE}/endpoints`, send('POST', input)),
  updateEndpoint: (id: string, input: EndpointInput) => apiFetch<SandboxState>(`${BASE}/endpoints/${id}`, send('PUT', input)),
  activate: (id: string, scenarioId: string) => apiFetch<SandboxState>(`${BASE}/endpoints/${id}/active`, send('PATCH', { scenarioId })),
  deleteEndpoint: (id: string) => apiFetch<SandboxState>(`${BASE}/endpoints/${id}`, send('DELETE')),
  createRequest: (input: RequestInput) => apiFetch<SandboxState>(`${BASE}/requests`, send('POST', input)),
  updateRequest: (id: string, input: RequestInput) => apiFetch<SandboxState>(`${BASE}/requests/${id}`, send('PUT', input)),
  deleteRequest: (id: string) => apiFetch<SandboxState>(`${BASE}/requests/${id}`, send('DELETE')),
  createFolder: (input: FolderInput) => apiFetch<SandboxState>(`${BASE}/folders`, send('POST', input)),
  updateFolder: (id: string, input: FolderInput) => apiFetch<SandboxState>(`${BASE}/folders/${id}`, send('PUT', input)),
  /** Its requests and subfolders move up to its parent. */
  deleteFolder: (id: string) => apiFetch<SandboxState>(`${BASE}/folders/${id}`, send('DELETE')),
  createEnvironment: (input: EnvironmentInput) => apiFetch<SandboxState>(`${BASE}/environments`, send('POST', input)),
  updateEnvironment: (id: string, input: EnvironmentInput) => apiFetch<SandboxState>(`${BASE}/environments/${id}`, send('PUT', input)),
  deleteEnvironment: (id: string) => apiFetch<SandboxState>(`${BASE}/environments/${id}`, send('DELETE')),
  activateEnvironment: (id: string | null) => apiFetch<SandboxState>(`${BASE}/environments-active`, send('PUT', { id })),
  logs: () => apiFetch<TrafficEntry[]>(`${BASE}/logs`),
  clearLogs: () => apiFetch<{ ok: boolean }>(`${BASE}/logs`, send('DELETE')),
  /** Sends the request as edited (saved or not); requestId links the exchange to the saved one. */
  send: (request: RequestInput, requestId?: string, environmentId?: string) => apiFetch<TrafficEntry>(`${BASE}/send`, send('POST', { request, requestId, environmentId })),
}

export const STATE_KEY = 'buswatch.sandbox.state'

export function newScenario(name = 'Success 200', status = 200): Scenario {
  return { id: crypto.randomUUID().slice(0, 8), name, status, latencyMs: 0, mode: 'respond', headers: { 'content-type': 'application/json' }, body: '{\n  "ok": true\n}' }
}

export function headersToText(headers: Record<string, string>): string {
  return Object.entries(headers).map(([key, value]) => `${key}: ${value}`).join('\n')
}

export function textToHeaders(text: string): { headers: Record<string, string>; error?: string } {
  const headers: Record<string, string> = {}
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.trim()
    if (!line) continue
    const colon = line.indexOf(':')
    if (colon <= 0) return { headers, error: `Line ${index + 1}: expected "Name: value"` }
    const name = line.slice(0, colon).trim()
    if (!/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(name)) return { headers, error: `Line ${index + 1}: invalid header name` }
    headers[name] = line.slice(colon + 1).trim()
  }
  return { headers }
}

/** null si el texto no es JSON válido (p. ej. una plantilla {{...}} fuera de comillas). */
export function formatJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return null
  }
}

export function statusTone(status: number): 'ok' | 'warn' | 'danger' | 'neutral' {
  if (status === 0) return 'danger'
  if (status >= 500) return 'danger'
  if (status >= 400) return 'warn'
  if (status >= 200) return 'ok'
  return 'neutral'
}

export function newRequest(integrationId: string, name = 'New request', folderId: string | null = null): RequestInput {
  return {
    integrationId,
    folderId,
    name,
    method: 'GET',
    url: '{{baseUrl}}/',
    params: [],
    headers: [],
    auth: { type: 'none' },
    body: { mode: 'none', raw: '', form: [] },
    settings: { followRedirects: true, verifyTls: true },
  }
}

/** "Parent / Child" path of a folder, for selects. */
export function folderPath(folders: Folder[], id: string | null | undefined): string {
  const names: string[] = []
  for (let current = folders.find((item) => item.id === id); current; current = folders.find((item) => item.id === current!.parentId)) {
    names.unshift(current.name)
    if (names.length > 20) break
  }
  return names.join(' / ')
}

/** Query string of the URL as rows (raw, without decoding: values may hold {{variables}}). */
export function urlParams(url: string): KeyValue[] {
  const index = url.indexOf('?')
  if (index < 0) return []
  return url
    .slice(index + 1)
    .split('&')
    .filter((part) => part !== '')
    .map((part) => {
      const eq = part.indexOf('=')
      return { key: eq < 0 ? part : part.slice(0, eq), value: eq < 0 ? '' : part.slice(eq + 1), enabled: true }
    })
}

/** URL with its query string rebuilt from the enabled rows. */
export function withParams(url: string, params: KeyValue[]): string {
  const base = url.split('?')[0]
  const query = params.filter((row) => row.enabled && row.key).map((row) => (row.value === '' ? row.key : `${row.key}=${row.value}`)).join('&')
  return query ? `${base}?${query}` : base
}

/** {{names}} used in a request that look like environment variables (not dynamic or request.* values). */
export function variablesIn(text: string): string[] {
  const names = new Set<string>()
  for (const match of text.matchAll(/\{\{\s*([\w.+-]+)\s*\}\}/g)) {
    const name = match[1]
    if (['uuid', 'now', 'timestamp'].includes(name) || /^now[+-]\d+[smhd]$/.test(name) || name.startsWith('request.')) continue
    names.add(name)
  }
  return [...names]
}
