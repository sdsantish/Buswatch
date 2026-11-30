const API_BASE = 'http://localhost:4008/api/sandbox'

export interface MockEndpoint {
  id: string
  namespace: string
  method: string
  path: string
  activeScenarioId: string
  scenarios: MockScenario[]
}

export interface MockScenario {
  id: string
  name: string
  statusCode: number
  latencyMs: number
  responseHeaders: Record<string, string>
  responseBody: Record<string, any>
}

export interface WebhookTemplate {
  id: string
  namespace: string
  name: string
  targetUrl: string
  method: string
  headers: Record<string, string>
  payload: Record<string, any>
  hmacSecret?: string
}

export interface TrafficLog {
  id: string
  timestamp: string
  direction: 'inbound' | 'outbound'
  namespace: string
  method: string
  path: string
  statusCode: number
  latencyMs: number
  scenarioName?: string
}

export class SandboxAdminService {
  static async getEndpoints(): Promise<MockEndpoint[]> {
    const res = await fetch(`${API_BASE}/endpoints`)
    if (!res.ok) throw new Error(`Failed to fetch endpoints: ${res.statusText}`)
    return res.json()
  }

  static async createEndpoint(dto: {
    namespace: string
    method: string
    path: string
  }): Promise<MockEndpoint> {
    const res = await fetch(`${API_BASE}/endpoints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    if (!res.ok) throw new Error(`Failed to create endpoint: ${res.statusText}`)
    return res.json()
  }

  static async deleteEndpoint(id: string): Promise<void> {
    const res = await fetch(`${API_BASE}/endpoints/${id}`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`Failed to delete endpoint: ${res.statusText}`)
  }

  static async addScenario(endpointId: string, dto: {
    name: string
    statusCode: number
    latencyMs: number
    responseHeaders?: Record<string, string>
    responseBody?: Record<string, any>
  }): Promise<MockScenario> {
    const res = await fetch(`${API_BASE}/endpoints/${endpointId}/scenarios`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    if (!res.ok) throw new Error(`Failed to add scenario: ${res.statusText}`)
    return res.json()
  }

  static async setActiveScenario(endpointId: string, scenarioId: string): Promise<void> {
    const res = await fetch(`${API_BASE}/endpoints/${endpointId}/scenarios/${scenarioId}/activate`, {
      method: 'POST',
    })
    if (!res.ok) throw new Error(`Failed to set active scenario: ${res.statusText}`)
  }

  static async deleteScenario(endpointId: string, scenarioId: string): Promise<void> {
    const res = await fetch(`${API_BASE}/endpoints/${endpointId}/scenarios/${scenarioId}`, {
      method: 'DELETE',
    })
    if (!res.ok) throw new Error(`Failed to delete scenario: ${res.statusText}`)
  }

  static async getWebhooks(): Promise<WebhookTemplate[]> {
    const res = await fetch(`${API_BASE}/webhooks`)
    if (!res.ok) throw new Error(`Failed to fetch webhooks: ${res.statusText}`)
    return res.json()
  }

  static async createWebhook(dto: {
    namespace: string
    name: string
    targetUrl: string
    method: string
    headers?: Record<string, string>
    payload?: Record<string, any>
    hmacSecret?: string
  }): Promise<WebhookTemplate> {
    const res = await fetch(`${API_BASE}/webhooks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    if (!res.ok) throw new Error(`Failed to create webhook: ${res.statusText}`)
    return res.json()
  }

  static async deleteWebhook(id: string): Promise<void> {
    const res = await fetch(`${API_BASE}/webhooks/${id}`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`Failed to delete webhook: ${res.statusText}`)
  }

  static async dispatchWebhook(templateId: string, payloadOverrides?: Record<string, any>): Promise<any> {
    const res = await fetch(`${API_BASE}/webhooks/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId, payloadOverrides }),
    })
    if (!res.ok) {
      const error = await res.json().catch(() => ({}))
      throw error
    }
    return res.json()
  }

  static async getTrafficLogs(): Promise<TrafficLog[]> {
    const res = await fetch(`${API_BASE}/traffic`)
    if (!res.ok) throw new Error(`Failed to fetch traffic logs: ${res.statusText}`)
    return res.json()
  }

  static async clearTrafficLogs(): Promise<void> {
    const res = await fetch(`${API_BASE}/traffic`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`Failed to clear traffic logs: ${res.statusText}`)
  }

  static async getStatus(): Promise<{ status: string; version: string; endpointCount: number; webhookCount: number; logCount: number }> {
    const res = await fetch(`${API_BASE}/status`)
    if (!res.ok) throw new Error(`Failed to fetch status: ${res.statusText}`)
    return res.json()
  }
}
