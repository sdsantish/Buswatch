import { Controller, Get, Headers, Query, Req, Res } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { requestBase } from './entra.controller.js';
import { EntraService } from './entra.service.js';
import { GatewayConfigService } from './gateway.config.js';
import { GatewayLogService } from './gateway-log.service.js';
import { GatewayStateService } from './gateway-state.service.js';

/**
 * Local managed identity endpoint with the App Service protocol (api-version 2019-08-01). An app gets tokens
 * through ManagedIdentityCredential, unchanged, when it runs with IDENTITY_ENDPOINT=<base>/msi/token and
 * IDENTITY_HEADER=<identityHeader>.
 */
@Controller('msi')
export class MsiController {
  constructor(
    private readonly entra: EntraService,
    private readonly hot: GatewayConfigService,
    private readonly state: GatewayStateService,
    private readonly log: GatewayLogService,
  ) {}

  @Get('token')
  async token(
    @Query() query: Record<string, string | undefined>,
    @Headers('x-identity-header') header: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const clientId = query.client_id ?? query.clientid;
    const principalId = query.principal_id ?? query.object_id;
    const resource = (query.resource ?? '').replace(/\/\.default$/, '');
    const identity = clientId
      ? this.state.identityByClientId(clientId)
      : principalId
        ? this.state.get().identities.find((item) => item.principalId === principalId)
        : undefined;
    const fail = (status: number, message: string) => {
      this.log.addToken({ id: randomUUID(), at: new Date().toISOString(), source: 'msi', grantType: 'managed_identity', clientId, appName: identity?.name, scope: resource, status, error: message });
      res.status(status).json({ statusCode: status, message, correlationId: randomUUID() });
    };

    if (header !== this.hot.config.identityHeader) return fail(401, 'X-IDENTITY-HEADER is missing or does not match the identityHeader of the local gateway.');
    if (!resource) return fail(400, "The 'resource' query parameter is required.");
    if (!clientId && !principalId) {
      return fail(400, 'There is no system-assigned identity locally: pass the client_id of a user-assigned managed identity (Identity & Gateway → Managed identities).');
    }
    if (!identity) return fail(400, `No user-assigned managed identity with ${clientId ? `client_id ${clientId}` : `principal_id ${principalId}`} in tenant ${this.hot.config.tenantId}.`);

    const issued = await this.entra.issueForIdentity(identity, requestBase(req), resource);
    this.log.addToken({
      id: randomUUID(),
      at: new Date().toISOString(),
      source: 'msi',
      grantType: 'managed_identity',
      clientId: identity.clientId,
      appName: identity.name,
      scope: resource,
      audience: resource,
      status: 200,
      expiresAt: issued.expiresAt,
      token: issued.token,
    });
    const expiresOn = Math.floor(new Date(issued.expiresAt).getTime() / 1000);
    res.json({
      access_token: issued.token,
      expires_on: String(expiresOn),
      expires_in: String(issued.expiresIn),
      resource,
      token_type: 'Bearer',
      client_id: identity.clientId,
    });
  }
}
