export class RegisterAppDto {
  name: string = ''
  ttlMinutes: number = 60
  appRoles: { name: string; value: string; description: string }[] = []
}

export class CreateApiRouteDto {
  prefix: string = ''
  targetUrl: string = ''
  requiresSubscriptionKey: boolean = false
  requiresJwt: boolean = false
  requiredScopes: string[] = []
  requiredAudience?: string
  headerTransforms: { from: string; to: string }[] = []
}

export class RequestTokenDto {
  grantType: 'client_credentials' | 'password' = 'client_credentials'
  clientId: string = ''
  clientSecret: string = ''
  scope?: string
  audience?: string
  username?: string
  password?: string
  customClaims?: Record<string, any>
}

export class CreateSubscriptionKeyDto {
  apiRouteId: string = ''
  expiresInDays?: number
}

export class UpdateGatewayConfigDto {
  appRegistrations?: any[]
  apiRoutes?: any[]
  subscriptionKeys?: any[]
}
