import { Injectable, Logger } from '@nestjs/common'
import axios, { AxiosRequestConfig } from 'axios'
import { jwtVerify } from 'jose'
import type { GatewayEvent } from '../types.js'
import { HotConfigService } from './hot-config.service.js'

@Injectable()
export class ApimProxyService {
  private logger = new Logger('ApimProxyService')
  private events: GatewayEvent[] = []

  constructor(private hotConfig: HotConfigService) {}

  async proxyRequest(
    method: string,
    path: string,
    headers: Record<string, any>,
    body?: any,
    publicKey?: CryptoKey
  ): Promise<{ status: number; data: any; headers: Record<string, any>; latencyMs: number }> {
    const start = Date.now()
    const config = this.hotConfig.getConfig()

    const matchedRoute = config.apiRoutes.find(
      (r) => path.startsWith(`/apim${r.prefix}`) || path.startsWith(r.prefix)
    )

    if (!matchedRoute) {
      const event: GatewayEvent = {
        timestamp: new Date(),
        type: 'request_proxied',
        method,
        route: path,
        statusCode: 404,
        validationResult: 'Route not found',
        latencyMs: Date.now() - start,
      }
      this.recordEvent(event)
      throw new Error('Route not found')
    }

    // Validate Subscription Key
    if (matchedRoute.requiresSubscriptionKey) {
      const subKey = headers['ocp-apim-subscription-key'] || headers['Ocp-Apim-Subscription-Key']
      const key = config.subscriptionKeys.find((k) => k.key === subKey && k.apiRouteId === matchedRoute.id)
      if (!key || !key.active || (key.expiresAt && key.expiresAt < new Date())) {
        const event: GatewayEvent = {
          timestamp: new Date(),
          type: 'request_proxied',
          method,
          route: path,
          statusCode: 401,
          validationResult: 'Invalid subscription key',
          latencyMs: Date.now() - start,
        }
        this.recordEvent(event)
        throw new Error('Invalid or expired subscription key')
      }
    }

    // Validate JWT
    if (matchedRoute.requiresJwt && publicKey) {
      const authHeader = headers.authorization || headers.Authorization
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        const event: GatewayEvent = {
          timestamp: new Date(),
          type: 'request_proxied',
          method,
          route: path,
          statusCode: 401,
          validationResult: 'Missing JWT token',
          latencyMs: Date.now() - start,
        }
        this.recordEvent(event)
        throw new Error('Missing JWT token')
      }

      const token = authHeader.substring(7)
      try {
        const { payload } = await jwtVerify(token, publicKey)
        if (matchedRoute.requiredAudience && payload.aud !== matchedRoute.requiredAudience) {
          throw new Error('Invalid audience')
        }
        if (matchedRoute.requiredScopes && matchedRoute.requiredScopes.length > 0) {
          const tokenScopes = (payload.scope as string)?.split(' ') || []
          const hasRequiredScopes = matchedRoute.requiredScopes.some((s) => tokenScopes.includes(s))
          if (!hasRequiredScopes) throw new Error('Insufficient scopes')
        }
      } catch (err) {
        const event: GatewayEvent = {
          timestamp: new Date(),
          type: 'request_proxied',
          method,
          route: path,
          statusCode: 403,
          validationResult: `JWT validation failed: ${err}`,
          latencyMs: Date.now() - start,
        }
        this.recordEvent(event)
        throw err
      }
    }

    // Build target URL
    const relativePath = path.replace(`/apim${matchedRoute.prefix}`, '').replace(matchedRoute.prefix, '')
    const targetUrl = `${matchedRoute.targetUrl}${relativePath}`

    // Apply header transforms
    const transformedHeaders = { ...headers }
    matchedRoute.headerTransforms.forEach((t) => {
      if (transformedHeaders[t.from]) {
        transformedHeaders[t.to] = transformedHeaders[t.from]
        delete transformedHeaders[t.from]
      }
    })

    // Inject standard headers
    transformedHeaders['X-Correlation-Id'] = headers['x-correlation-id'] || `corr-${Date.now()}`
    transformedHeaders['X-Gateway-Route'] = matchedRoute.id

    try {
      const axiosConfig: AxiosRequestConfig = {
        method: method.toUpperCase() as any,
        url: targetUrl,
        headers: transformedHeaders,
        validateStatus: () => true,
      }

      if (body && ['POST', 'PUT', 'PATCH'].includes(method.toUpperCase())) {
        axiosConfig.data = body
      }

      const response = await axios(axiosConfig)
      const latencyMs = Date.now() - start

      const event: GatewayEvent = {
        timestamp: new Date(),
        type: 'request_proxied',
        method,
        route: path,
        statusCode: response.status,
        validationResult: 'Policy validation passed',
        latencyMs,
      }
      this.recordEvent(event)

      return {
        status: response.status,
        data: response.data,
        headers: response.headers as Record<string, any>,
        latencyMs,
      }
    } catch (err) {
      const latencyMs = Date.now() - start
      const event: GatewayEvent = {
        timestamp: new Date(),
        type: 'request_proxied',
        method,
        route: path,
        statusCode: 502,
        validationResult: 'Backend error',
        latencyMs,
        error: String(err),
      }
      this.recordEvent(event)
      throw err
    }
  }

  recordEvent(event: GatewayEvent) {
    this.events.push(event)
    if (this.events.length > 1000) this.events.shift()
  }

  getEvents(limit = 100): GatewayEvent[] {
    return this.events.slice(-limit)
  }

  clearEvents() {
    this.events = []
  }

  getAllEvents(): GatewayEvent[] {
    return [...this.events]
  }
}
