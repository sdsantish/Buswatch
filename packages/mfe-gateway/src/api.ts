import { apiFetch } from '@buswatch/shared-sdk'

export interface AppRegistration {
  id: string
  name: string
  clientId: string
  clientSecret: string
  ttlMinutes: number
  roles: string[]
  scopes: string[]
  createdAt: string
}

export interface ApiRoute {
  id: string
  name: string
  prefix: string
  targetUrl: string
  requireSubscription: boolean
  /** Header with the subscription key; undefined = Ocp-Apim-Subscription-Key. */
  subscriptionKeyHeader?: string
  requireJwt: boolean
  requiredAudience?: string
  requiredScopes: string[]
  injectHeaders: Record<string, string>
  removeHeaders: string[]
  createdAt: string
}

export interface SubscriptionKey {
  id: string
  name: string
  key: string
  active: boolean
  createdAt: string
  lastUsedAt?: string
  useCount?: number
}

export interface ManagedIdentity {
  id: string
  name: string
  clientId: string
  principalId: string
  createdAt: string
}

export interface RoleAssignment {
  id: string
  principalClientId: string
  role: string
  /** "*" = the whole storage account, otherwise a container or queue. */
  resource: string
  createdAt: string
}

export interface RoleDefinition {
  service: 'blob' | 'queue' | 'keyvault'
  actions: string[]
  description: string
}

export interface Endpoints {
  tenantId: string
  issuer: string
  discovery: string
  jwks: string
  token: string
  apim: string
  msi: string
}

export interface GatewayView {
  apps: AppRegistration[]
  apis: ApiRoute[]
  keys: SubscriptionKey[]
  identities: ManagedIdentity[]
  assignments: RoleAssignment[]
  endpoints: Endpoints
  kid: string
  identityHeader: string
  roleDefinitions: Record<string, RoleDefinition>
  apimHttps: { enabled: boolean; listening: boolean; error?: string; url: string }
}

export type PolicyOutcome = 'ok' | 'no-route' | 'missing-key' | 'invalid-key' | 'missing-jwt' | 'invalid-jwt' | 'forbidden' | 'backend-error'

export interface TrafficEntry {
  id: string
  at: string
  method: string
  path: string
  apiId?: string
  apiName?: string
  targetUrl?: string
  policy: PolicyOutcome
  policyDetail: string
  status: number
  durationMs: number
  consumer?: string
  correlationId: string
  requestHeaders: Record<string, string>
  forwardedHeaders?: Record<string, string>
  requestBody?: string
  requestBodySize: number
  responseHeaders?: Record<string, string>
  responseBody?: string
  responseBodySize?: number
}

export interface TokenEntry {
  id: string
  at: string
  source: 'endpoint' | 'debugger' | 'msi'
  grantType: string
  clientId?: string
  appName?: string
  scope?: string
  audience?: string
  status: number
  error?: string
  expiresAt?: string
  token?: string
}

export interface IssuedToken {
  token: string
  expiresIn: number
  expiresAt: string
  audience: string
}

export interface TokenInspection {
  header: Record<string, unknown> | null
  payload: Record<string, unknown> | null
  signature: 'valid' | 'invalid' | 'foreign'
  error?: string
  issuedAt?: string
  expiresAt?: string
  expired?: boolean
  issuerMatches?: boolean
}

export type ApiInput = Omit<ApiRoute, 'id' | 'createdAt'>

const BASE = '/api/gateway'
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })

export const gatewayApi = {
  state: () => apiFetch<GatewayView>(`${BASE}/state`),
  importState: (state: Pick<GatewayView, 'apps' | 'apis' | 'keys'> & Partial<Pick<GatewayView, 'identities' | 'assignments'>>) => apiFetch<GatewayView>(`${BASE}/state`, json('PUT', state)),
  createApp: (input: { name: string; ttlMinutes: number; roles: string[]; scopes: string[] }) => apiFetch<GatewayView>(`${BASE}/apps`, json('POST', input)),
  rotateSecret: (id: string) => apiFetch<GatewayView>(`${BASE}/apps/${id}/secret`, json('POST')),
  deleteApp: (id: string) => apiFetch<GatewayView>(`${BASE}/apps/${id}`, json('DELETE')),
  createApi: (input: ApiInput) => apiFetch<GatewayView>(`${BASE}/apis`, json('POST', input)),
  updateApi: (id: string, input: ApiInput) => apiFetch<GatewayView>(`${BASE}/apis/${id}`, json('PUT', input)),
  deleteApi: (id: string) => apiFetch<GatewayView>(`${BASE}/apis/${id}`, json('DELETE')),
  createKey: (name: string, key?: string) => apiFetch<GatewayView>(`${BASE}/keys`, json('POST', { name, ...(key ? { key } : {}) })),
  setKeyActive: (id: string, active: boolean) => apiFetch<GatewayView>(`${BASE}/keys/${id}`, json('PATCH', { active })),
  deleteKey: (id: string) => apiFetch<GatewayView>(`${BASE}/keys/${id}`, json('DELETE')),
  createIdentity: (name: string, clientId?: string) => apiFetch<GatewayView>(`${BASE}/identities`, json('POST', { name, ...(clientId ? { clientId } : {}) })),
  deleteIdentity: (id: string) => apiFetch<GatewayView>(`${BASE}/identities/${id}`, json('DELETE')),
  createAssignment: (input: { principalClientId: string; role: string; resource: string }) => apiFetch<GatewayView>(`${BASE}/assignments`, json('POST', input)),
  deleteAssignment: (id: string) => apiFetch<GatewayView>(`${BASE}/assignments/${id}`, json('DELETE')),
  logs: () => apiFetch<{ traffic: TrafficEntry[]; tokens: TokenEntry[] }>(`${BASE}/logs`),
  clearLogs: (kind: 'traffic' | 'tokens') => apiFetch<{ ok: boolean }>(`${BASE}/logs?kind=${kind}`, json('DELETE')),
  generate: (input: { appId: string; audience?: string; customClaims?: Record<string, unknown> }) => apiFetch<IssuedToken>(`${BASE}/token`, json('POST', input)),
  inspect: (token: string) => apiFetch<TokenInspection>(`${BASE}/token/inspect`, json('POST', { token })),
}

/** Copia del estado en el workspace exportable (buswatch-workspace.json). */
export const STATE_KEY = 'buswatch.gateway.state'

export const POLICY_LABEL: Record<PolicyOutcome, string> = {
  ok: 'Auth OK',
  'no-route': '404 No route',
  'missing-key': '401 Missing key',
  'invalid-key': '401 Invalid key',
  'missing-jwt': '401 Missing JWT',
  'invalid-jwt': '401 Invalid JWT',
  forbidden: '403 Scope',
  'backend-error': 'Backend error',
}

export function splitList(text: string): string[] {
  return text.split(/[\s,]+/).map((item) => item.trim()).filter(Boolean)
}
