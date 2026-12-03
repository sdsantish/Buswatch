import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { EntraService } from './entra.service.js';
import { GatewayConfigService } from './gateway.config.js';
import { GatewayLogService } from './gateway-log.service.js';
import { GatewayStateService } from './gateway-state.service.js';

export function requestBase(req: Request): string {
  return `${req.protocol}://${req.get('x-forwarded-host') ?? req.get('host')}`;
}

/**
 * Endpoints con la forma de Entra ID: cualquier librería OIDC (MSAL, Spring Security, jose, azure-identity
 * con authority_host local) descubre el issuer y valida firmas sin salir a internet.
 */
@Controller('entra/:tenant')
export class EntraController {
  constructor(
    private readonly entra: EntraService,
    private readonly hot: GatewayConfigService,
    private readonly state: GatewayStateService,
    private readonly log: GatewayLogService,
  ) {}

  private checkTenant(tenant: string, res: Response): boolean {
    if (tenant === this.hot.config.tenantId) return true;
    res.status(400).json({
      error: 'invalid_tenant',
      error_description: `AADSTS90002: Tenant '${tenant}' not found. This local issuer serves '${this.hot.config.tenantId}'.`,
    });
    return false;
  }

  @Get('v2.0/.well-known/openid-configuration')
  discovery(@Param('tenant') tenant: string, @Req() req: Request, @Res() res: Response) {
    if (this.checkTenant(tenant, res)) res.json(this.entra.discovery(requestBase(req)));
  }

  @Get('discovery/v2.0/keys')
  keys(@Param('tenant') tenant: string, @Res() res: Response) {
    if (this.checkTenant(tenant, res)) res.json(this.entra.jwks());
  }

  /** client_credentials con client_secret_post o client_secret_basic. */
  @Post('oauth2/v2.0/token')
  @HttpCode(200)
  async token(
    @Param('tenant') tenant: string,
    @Body() body: Record<string, string | undefined>,
    @Headers('authorization') authorization: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    if (!this.checkTenant(tenant, res)) return;
    let clientId = body?.client_id;
    let clientSecret = body?.client_secret;
    if (authorization?.startsWith('Basic ')) {
      const [user, ...rest] = Buffer.from(authorization.slice(6), 'base64').toString('utf8').split(':');
      clientId ??= decodeURIComponent(user);
      clientSecret ??= decodeURIComponent(rest.join(':'));
    }
    const grantType = body?.grant_type ?? '';
    const scope = body?.scope;
    const app = clientId ? this.state.appByClientId(clientId) : undefined;
    const fail = (status: number, error: string, description: string) => {
      this.log.addToken({ id: randomUUID(), at: new Date().toISOString(), source: 'endpoint', grantType, clientId, appName: app?.name, scope, status, error: description });
      res.status(status).json({ error, error_description: description, timestamp: new Date().toISOString(), trace_id: randomUUID(), correlation_id: randomUUID() });
    };

    if (grantType !== 'client_credentials') return fail(400, 'unsupported_grant_type', `AADSTS70003: grant_type '${grantType}' is not supported here; use client_credentials.`);
    if (!clientId) return fail(400, 'invalid_request', "AADSTS900144: The request body must contain the parameter 'client_id'.");
    if (!app) return fail(400, 'unauthorized_client', `AADSTS700016: Application with identifier '${clientId}' was not found in tenant '${tenant}'.`);
    if (!clientSecret || clientSecret !== app.clientSecret) return fail(401, 'invalid_client', 'AADSTS7000215: Invalid client secret provided.');
    if (scope && !scope.split(/\s+/).some((item) => item.endsWith('/.default'))) {
      return fail(400, 'invalid_scope', `AADSTS1002012: The provided value for scope ${scope} is not valid. Client credential flows must have a scope value with /.default suffixed to the resource identifier.`);
    }

    const audience = this.entra.audienceFromScope(scope, app);
    const issued = await this.entra.issue(app, requestBase(req), { audience });
    this.log.addToken({
      id: randomUUID(),
      at: new Date().toISOString(),
      source: 'endpoint',
      grantType,
      clientId,
      appName: app.name,
      scope,
      audience,
      status: 200,
      expiresAt: issued.expiresAt,
      token: issued.token,
    });
    res.json({ token_type: 'Bearer', expires_in: issued.expiresIn, ext_expires_in: issued.expiresIn, access_token: issued.token });
  }
}
