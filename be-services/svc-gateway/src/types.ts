// Gateway Configuration Types

export interface AppRegistration {
  id: string
  name: string
  clientId: string
  clientSecret: string
  redirectUris: string[]
  appRoles: { name: string; value: string; description: string }[]
  createdAt: Date
  ttlMinutes: number
}

export interface ApiRoute {
  id: string
  prefix: string
  targetUrl: string
  requiresSubscriptionKey: boolean
  requiresJwt: boolean
  requiredScopes: string[]
  requiredAudience?: string
  headerTransforms: { from: string; to: string }[]
  createdAt: Date
}

export interface SubscriptionKey {
  id: string
  key: string
  apiRouteId: string
  active: boolean
  createdAt: Date
  expiresAt?: Date
}

export interface GatewayConfig {
  appRegistrations: AppRegistration[]
  apiRoutes: ApiRoute[]
  subscriptionKeys: SubscriptionKey[]
  rsaPrivateKey?: string
  rsaPublicKey?: string
  jwtIssuer: string
  jwtAudience: string
}

export interface TokenRequest {
  grantType: 'client_credentials' | 'password' | 'authorization_code'
  clientId: string
  clientSecret: string
  scope?: string
  audience?: string
  username?: string
  password?: string
  customClaims?: Record<string, any>
}

export interface TokenResponse {
  accessToken: string
  tokenType: 'Bearer'
  expiresIn: number
  issuedAt: number
}

export interface OidcDiscovery {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri: string
  response_types_supported: string[]
  subject_types_supported: string[]
  id_token_signing_alg_values_supported: string[]
  scopes_supported: string[]
  claims_supported: string[]
}

export interface JwksResponse {
  keys: Array<{
    kty: string
    use: string
    kid: string
    n: string
    e: string
  }>
}

export interface GatewayEvent {
  timestamp: Date
  type: 'token_issued' | 'request_proxied'
  clientId?: string
  method?: string
  route?: string
  statusCode?: number
  latencyMs?: number
  validationResult?: string
  error?: string
}
