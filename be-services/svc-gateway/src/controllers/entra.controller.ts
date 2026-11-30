import { Controller, Post, Get, Body, Param, HttpException, HttpStatus } from '@nestjs/common'
import type { OidcDiscovery, JwksResponse, TokenRequest, TokenResponse } from '../types.js'
import { EntraIdService } from '../services/entra-id.service.js'
import { HotConfigService } from '../services/hot-config.service.js'
import { exportSPKI, exportSPKI as spki } from 'jose'

@Controller('entra/:tenantId')
export class EntraController {
  constructor(
    private entraIdService: EntraIdService,
    private hotConfigService: HotConfigService
  ) {}

  @Get('v2.0/.well-known/openid-configuration')
  async getOidcDiscovery(@Param('tenantId') tenantId: string): Promise<OidcDiscovery> {
    const config = this.hotConfigService.getConfig()
    return {
      issuer: config.jwtIssuer,
      authorization_endpoint: `${config.jwtIssuer}/authorize`,
      token_endpoint: `${config.jwtIssuer}/${tenantId}/oauth2/v2.0/token`,
      jwks_uri: `${config.jwtIssuer}/${tenantId}/discovery/v2.0/keys`,
      response_types_supported: ['code', 'token', 'id_token'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'profile', 'email'],
      claims_supported: ['aud', 'iss', 'iat', 'exp', 'sub', 'appid', 'tid'],
    }
  }

  @Get('discovery/v2.0/keys')
  async getJwks(@Param('tenantId') tenantId: string): Promise<JwksResponse> {
    // This would return the actual public key in JWKS format
    // For simplicity, returning a placeholder structure
    return {
      keys: [
        {
          kty: 'RSA',
          use: 'sig',
          kid: `key-${tenantId}`,
          n: 'placeholder-modulus',
          e: 'AQAB',
        },
      ],
    }
  }

  @Post('oauth2/v2.0/token')
  async issueToken(
    @Body() req: TokenRequest,
    @Param('tenantId') tenantId: string
  ): Promise<TokenResponse> {
    try {
      if (!req.clientId || !req.clientSecret) {
        throw new HttpException('Missing client credentials', HttpStatus.BAD_REQUEST)
      }

      return await this.entraIdService.issueToken(
        req.clientId,
        req.clientSecret,
        req.scope || req.audience,
        req.customClaims
      )
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Token issuance failed',
        HttpStatus.UNAUTHORIZED
      )
    }
  }
}
