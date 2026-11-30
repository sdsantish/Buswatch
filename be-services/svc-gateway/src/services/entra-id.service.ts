import { Injectable, Logger } from '@nestjs/common'
import { SignJWT, generateKeyPair } from 'jose'
import type { GatewayEvent, TokenResponse } from '../types.js'
import { HotConfigService } from './hot-config.service.js'

@Injectable()
export class EntraIdService {
  private logger = new Logger('EntraIdService')
  private events: GatewayEvent[] = []
  private keyPair: { publicKey: CryptoKey; privateKey: CryptoKey } | null = null

  constructor(private hotConfig: HotConfigService) {}

  async generateRsaKeyPair() {
    try {
      const { publicKey, privateKey } = await generateKeyPair('RS256')
      this.keyPair = { publicKey, privateKey }
      this.logger.log('Generated RSA-2048 key pair for JWT signing')
      return { publicKey, privateKey }
    } catch (err) {
      this.logger.error(`Failed to generate key pair: ${err}`)
      throw err
    }
  }

  async issueToken(
    clientId: string,
    clientSecret: string,
    scope?: string,
    customClaims?: Record<string, any>
  ): Promise<TokenResponse> {
    if (!this.keyPair) throw new Error('RSA key pair not initialized')

    const config = this.hotConfig.getConfig()
    const app = config.appRegistrations.find((a) => a.clientId === clientId)

    if (!app || app.clientSecret !== clientSecret) {
      this.recordEvent({
        timestamp: new Date(),
        type: 'token_issued',
        clientId,
        statusCode: 401,
        validationResult: 'Invalid credentials',
        error: 'Client authentication failed',
      })
      throw new Error('Invalid client credentials')
    }

    const expiresInSeconds = app.ttlMinutes * 60
    const now = Math.floor(Date.now() / 1000)
    const exp = now + expiresInSeconds

    const jwt = await new SignJWT({
      aud: config.jwtAudience,
      iss: config.jwtIssuer,
      sub: clientId,
      appid: app.id,
      iat: now,
      exp,
      scope: scope || 'default',
      ...customClaims,
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .sign(this.keyPair.privateKey)

    this.recordEvent({
      timestamp: new Date(),
      type: 'token_issued',
      clientId,
      statusCode: 200,
      validationResult: 'Token issued',
    })

    return {
      accessToken: jwt,
      tokenType: 'Bearer',
      expiresIn: expiresInSeconds,
      issuedAt: now,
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
}
