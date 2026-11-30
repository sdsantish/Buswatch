import { Injectable, Logger } from '@nestjs/common'
import { promises as fs } from 'fs'
import { join } from 'path'
import { randomUUID } from 'crypto'
import type { GatewayConfig, AppRegistration, ApiRoute, SubscriptionKey } from '../types.js'

@Injectable()
export class HotConfigService {
  private logger = new Logger('HotConfigService')
  private config: GatewayConfig | null = null
  private configPath = join(process.cwd(), '.buswatch-data', 'gateway.config.json')

  async initialize() {
    try {
      const data = await fs.readFile(this.configPath, 'utf-8')
      this.config = JSON.parse(data)
      this.logger.log(`Loaded gateway config from ${this.configPath}`)
    } catch (err) {
      this.logger.log('No existing gateway config, initializing fresh')
      this.config = {
        appRegistrations: [],
        apiRoutes: [],
        subscriptionKeys: [],
        jwtIssuer: 'https://localhost:4005/entra',
        jwtAudience: 'buswatch-gateway',
      }
      await this.persist()
    }
  }

  private async persist() {
    try {
      const dir = join(process.cwd(), '.buswatch-data')
      await fs.mkdir(dir, { recursive: true })
      await fs.writeFile(this.configPath, JSON.stringify(this.config, null, 2), 'utf-8')
      this.logger.debug(`Persisted gateway config to ${this.configPath}`)
    } catch (err) {
      this.logger.error(`Failed to persist config: ${err}`)
    }
  }

  getConfig(): GatewayConfig {
    if (!this.config) throw new Error('Config not initialized')
    return this.config
  }

  async registerApp(name: string, ttlMinutes: number, appRoles: any[]): Promise<AppRegistration> {
    if (!this.config) throw new Error('Config not initialized')
    const app: AppRegistration = {
      id: randomUUID(),
      name,
      clientId: randomUUID(),
      clientSecret: randomUUID(),
      redirectUris: [],
      appRoles: appRoles || [],
      createdAt: new Date(),
      ttlMinutes,
    }
    this.config.appRegistrations.push(app)
    await this.persist()
    return app
  }

  async createApiRoute(dto: any): Promise<ApiRoute> {
    if (!this.config) throw new Error('Config not initialized')
    const route: ApiRoute = {
      id: randomUUID(),
      prefix: dto.prefix,
      targetUrl: dto.targetUrl,
      requiresSubscriptionKey: dto.requiresSubscriptionKey || false,
      requiresJwt: dto.requiresJwt || false,
      requiredScopes: dto.requiredScopes || [],
      requiredAudience: dto.requiredAudience,
      headerTransforms: dto.headerTransforms || [],
      createdAt: new Date(),
    }
    this.config.apiRoutes.push(route)
    await this.persist()
    return route
  }

  async createSubscriptionKey(apiRouteId: string, expiresInDays?: number): Promise<SubscriptionKey> {
    if (!this.config) throw new Error('Config not initialized')
    const key: SubscriptionKey = {
      id: randomUUID(),
      key: randomUUID(),
      apiRouteId,
      active: true,
      createdAt: new Date(),
      expiresAt: expiresInDays ? new Date(Date.now() + expiresInDays * 86400000) : undefined,
    }
    this.config.subscriptionKeys.push(key)
    await this.persist()
    return key
  }

  async deleteApp(appId: string): Promise<void> {
    if (!this.config) throw new Error('Config not initialized')
    this.config.appRegistrations = this.config.appRegistrations.filter((a) => a.id !== appId)
    await this.persist()
  }

  async deleteApiRoute(routeId: string): Promise<void> {
    if (!this.config) throw new Error('Config not initialized')
    this.config.apiRoutes = this.config.apiRoutes.filter((r) => r.id !== routeId)
    this.config.subscriptionKeys = this.config.subscriptionKeys.filter((k) => k.apiRouteId !== routeId)
    await this.persist()
  }

  async revokeSubscriptionKey(keyId: string): Promise<void> {
    if (!this.config) throw new Error('Config not initialized')
    const key = this.config.subscriptionKeys.find((k) => k.id === keyId)
    if (key) key.active = false
    await this.persist()
  }

  setRsaKeys(privateKey: string, publicKey: string) {
    if (!this.config) throw new Error('Config not initialized')
    this.config.rsaPrivateKey = privateKey
    this.config.rsaPublicKey = publicKey
  }

  getRsaKeys() {
    if (!this.config) throw new Error('Config not initialized')
    return {
      privateKey: this.config.rsaPrivateKey,
      publicKey: this.config.rsaPublicKey,
    }
  }
}
