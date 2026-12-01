import { apiFetch } from '@buswatch/shared-sdk'

export const MOCK_METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export const WEBHOOK_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE', 'GET'] as const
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

export interface WebhookTemplate {
  id: string
  integrationId: string
  name: string
  method: (typeof WEBHOOK_METHODS)[number]
  url: string
  headers: Record<string, string>
  body: string
  createdAt: string
}

export interface SandboxState {
  integrations: Integration[]
  endpoints: MockEndpoint[]
  webhooks: WebhookTemplate[]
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
  webhookId?: string
  error?: string
  requestHeaders: Record<string, string>
  requestBody?: string
  responseHeaders?: Record<string, string>
  responseBody?: string
}

export type EndpointInput = Omit<MockEndpoint, 'id' | 'createdAt'>
export type WebhookInput = Omit<WebhookTemplate, 'id' | 'createdAt'>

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
  createWebhook: (input: WebhookInput) => apiFetch<SandboxState>(`${BASE}/webhooks`, send('POST', input)),
  updateWebhook: (id: string, input: WebhookInput) => apiFetch<SandboxState>(`${BASE}/webhooks/${id}`, send('PUT', input)),
  deleteWebhook: (id: string) => apiFetch<SandboxState>(`${BASE}/webhooks/${id}`, send('DELETE')),
  logs: () => apiFetch<TrafficEntry[]>(`${BASE}/logs`),
  clearLogs: () => apiFetch<{ ok: boolean }>(`${BASE}/logs`, send('DELETE')),
  dispatch: (input: { webhookId?: string; method: string; url: string; headers: Record<string, string>; body: string }) => apiFetch<TrafficEntry>(`${BASE}/dispatch`, send('POST', input)),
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
