import {
  AppRegistration,
  ApiRoute,
  SubscriptionKey,
  GatewayEvent,
} from '@buswatch/svc-gateway'

const API_BASE = 'http://localhost:4005/api/gateway'

export class GatewayAdminService {
  static async getApps(): Promise<AppRegistration[]> {
    const res = await fetch(`${API_BASE}/apps`)
    if (!res.ok) throw new Error(`Failed to fetch apps: ${res.statusText}`)
    return res.json()
  }

  static async registerApp(dto: {
    clientId: string
    secret: string
    displayName: string
    redirectUris?: string[]
    scopes?: string[]
  }): Promise<AppRegistration> {
    const res = await fetch(`${API_BASE}/apps`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    if (!res.ok) throw new Error(`Failed to register app: ${res.statusText}`)
    return res.json()
  }

  static async deleteApp(appId: string): Promise<void> {
    const res = await fetch(`${API_BASE}/apps/${appId}`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`Failed to delete app: ${res.statusText}`)
  }

  static async getRoutes(): Promise<ApiRoute[]> {
    const res = await fetch(`${API_BASE}/routes`)
    if (!res.ok) throw new Error(`Failed to fetch routes: ${res.statusText}`)
    return res.json()
  }

  static async createRoute(dto: {
    pathPrefix: string
    targetUrl: string
    requiredSubscriptionKey?: boolean
    jwtPolicy?: string
    headersToInject?: Record<string, string>
  }): Promise<ApiRoute> {
    const res = await fetch(`${API_BASE}/routes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    if (!res.ok) throw new Error(`Failed to create route: ${res.statusText}`)
    return res.json()
  }

  static async deleteRoute(routeId: string): Promise<void> {
    const res = await fetch(`${API_BASE}/routes/${routeId}`, {
      method: 'DELETE',
    })
    if (!res.ok) throw new Error(`Failed to delete route: ${res.statusText}`)
  }

  static async getSubscriptionKeys(): Promise<SubscriptionKey[]> {
    const res = await fetch(`${API_BASE}/subscriptions`)
    if (!res.ok)
      throw new Error(`Failed to fetch subscription keys: ${res.statusText}`)
    return res.json()
  }

  static async createSubscriptionKey(dto: {
    appId: string
    name: string
    expiresIn?: number
  }): Promise<SubscriptionKey> {
    const res = await fetch(`${API_BASE}/subscriptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    })
    if (!res.ok)
      throw new Error(`Failed to create subscription key: ${res.statusText}`)
    return res.json()
  }

  static async revokeSubscriptionKey(keyId: string): Promise<void> {
    const res = await fetch(`${API_BASE}/subscriptions/${keyId}`, {
      method: 'DELETE',
    })
    if (!res.ok)
      throw new Error(`Failed to revoke subscription key: ${res.statusText}`)
  }

  static async getAuditLog(): Promise<GatewayEvent[]> {
    const res = await fetch(`${API_BASE}/audit`)
    if (!res.ok) throw new Error(`Failed to fetch audit log: ${res.statusText}`)
    return res.json()
  }

  static async getStatus(): Promise<{ status: string; version: string }> {
    const res = await fetch(`${API_BASE}/status`)
    if (!res.ok) throw new Error(`Failed to fetch status: ${res.statusText}`)
    return res.json()
  }
}
