import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { requestBase } from './entra.controller.js';
import { EntraService } from './entra.service.js';
import { ApimHttpsService } from './apim-https.service.js';
import { CreateAppDto, CreateAssignmentDto, CreateIdentityDto, CreateKeyDto, GenerateTokenDto, ImportStateDto, InspectTokenDto, UpdateKeyDto, UpsertApiDto } from './gateway.dto.js';
import { GatewayLogService } from './gateway-log.service.js';
import { GatewayStateService } from './gateway-state.service.js';
import { GatewayConfigService } from './gateway.config.js';
import { ROLE_DEFINITIONS } from './rbac.js';

/** Administración del gateway local: estado, logs, generador e inspector de tokens. */
@Controller('api/gateway')
export class GatewayAdminController {
  constructor(
    private readonly state: GatewayStateService,
    private readonly entra: EntraService,
    private readonly log: GatewayLogService,
    private readonly hot: GatewayConfigService,
    private readonly apimHttps: ApimHttpsService,
  ) {}

  private view(req: Request) {
    return { ...this.state.get(), endpoints: this.entra.endpoints(requestBase(req)), kid: this.entra.kid, identityHeader: this.hot.config.identityHeader, roleDefinitions: ROLE_DEFINITIONS, apimHttps: this.apimHttps.status() };
  }

  @Get('state')
  getState(@Req() req: Request) {
    return this.view(req);
  }

  /** Import del workspace: reemplaza apps, APIs y claves. */
  @Put('state')
  async replace(@Body() dto: ImportStateDto, @Req() req: Request) {
    await this.state.replace(dto);
    return this.view(req);
  }

  @Post('apps')
  async createApp(@Body() dto: CreateAppDto, @Req() req: Request) {
    await this.state.createApp(dto);
    return this.view(req);
  }

  @Post('apps/:id/secret')
  @HttpCode(200)
  async rotate(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.state.rotateSecret(id);
    return this.view(req);
  }

  @Delete('apps/:id')
  async deleteApp(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.state.deleteApp(id);
    return this.view(req);
  }

  @Post('identities')
  async createIdentity(@Body() dto: CreateIdentityDto, @Req() req: Request) {
    await this.state.createIdentity(dto.name, dto.clientId);
    return this.view(req);
  }

  @Delete('identities/:id')
  async deleteIdentity(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.state.deleteIdentity(id);
    return this.view(req);
  }

  @Post('assignments')
  async createAssignment(@Body() dto: CreateAssignmentDto, @Req() req: Request) {
    await this.state.createAssignment(dto);
    return this.view(req);
  }

  @Delete('assignments/:id')
  async deleteAssignment(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.state.deleteAssignment(id);
    return this.view(req);
  }

  /** Effective grants (role → actions per resource) read by the Storage RBAC proxy. */
  @Get('rbac/grants')
  grants() {
    return { tenantId: this.hot.config.tenantId, grants: this.state.grants() };
  }

  @Post('apis')
  async createApi(@Body() dto: UpsertApiDto, @Req() req: Request) {
    await this.state.upsertApi(dto);
    return this.view(req);
  }

  @Put('apis/:id')
  async updateApi(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpsertApiDto, @Req() req: Request) {
    await this.state.upsertApi(dto, id);
    return this.view(req);
  }

  @Delete('apis/:id')
  async deleteApi(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.state.deleteApi(id);
    return this.view(req);
  }

  @Post('keys')
  async createKey(@Body() dto: CreateKeyDto, @Req() req: Request) {
    await this.state.createKey(dto.name, dto.key || undefined);
    return this.view(req);
  }

  @Patch('keys/:id')
  async updateKey(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateKeyDto, @Req() req: Request) {
    await this.state.setKeyActive(id, dto.active);
    return this.view(req);
  }

  @Delete('keys/:id')
  async deleteKey(@Param('id', ParseUUIDPipe) id: string, @Req() req: Request) {
    await this.state.deleteKey(id);
    return this.view(req);
  }

  @Get('logs')
  logs() {
    return this.log.list();
  }

  @Delete('logs')
  @HttpCode(200)
  clearLogs(@Query('kind') kind?: string) {
    this.log.clear(kind === 'traffic' || kind === 'tokens' ? kind : 'all');
    return { ok: true };
  }

  /** "Get token" del debugger: firma con la misma clave y queda en el log como source=debugger. */
  @Post('token')
  @HttpCode(200)
  async generate(@Body() dto: GenerateTokenDto, @Req() req: Request) {
    const app = this.state.findApp(dto.appId);
    const audience = dto.audience?.trim() || `api://${app.clientId}`;
    const issued = await this.entra.issue(app, requestBase(req), { audience, customClaims: dto.customClaims, delegated: true });
    this.log.addToken({
      id: randomUUID(),
      at: new Date().toISOString(),
      source: 'debugger',
      grantType: 'debugger',
      clientId: app.clientId,
      appName: app.name,
      audience,
      status: 200,
      expiresAt: issued.expiresAt,
      token: issued.token,
    });
    return issued;
  }

  @Post('token/inspect')
  @HttpCode(200)
  inspect(@Body() dto: InspectTokenDto, @Req() req: Request) {
    return this.entra.inspect(dto.token, requestBase(req));
  }
}
