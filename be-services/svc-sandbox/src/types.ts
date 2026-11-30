export interface MockEndpoint {
  id: string
  namespace: string
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH'
  path: string
  activeScenarioId: string
  scenarios: MockScenario[]
  createdAt: string
  updatedAt: string
}

export interface MockScenario {
  id: string
  name: string
  statusCode: number
  latencyMs: number
  responseHeaders: Record<string, string>
  responseBody: Record<string, any>
  isActive: boolean
}

export interface WebhookTemplate {
  id: string
  namespace: string
  name: string
  targetUrl: string
  method: 'POST' | 'PUT' | 'PATCH'
  headers: Record<string, string>
  payload: Record<string, any>
  hmacSecret?: string
  createdAt: string
  updatedAt: string
}

export interface TrafficLog {
  id: string
  timestamp: Date
  direction: 'inbound' | 'outbound'
  namespace: string
  method: string
  path: string
  statusCode: number
  latencyMs: number
  scenarioName?: string
  requestHeaders: Record<string, string>
  requestBody: Record<string, any>
  responseHeaders: Record<string, string>
  responseBody: Record<string, any>
}

export interface SandboxConfig {
  endpoints: MockEndpoint[]
  webhooks: WebhookTemplate[]
  trafficLogs: TrafficLog[]
}

export interface SandboxStatus {
  status: 'running' | 'offline'
  version: string
  endpointCount: number
  webhookCount: number
  logCount: number
}
