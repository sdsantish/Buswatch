import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, ServiceUnavailableException } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';
import { FunctionsAdminService } from './functions-admin.service.js';
import { CreateLocalAppDto, DetectPathDto, FunctionHostDto, InvokeAdminDto, InvokeHttpDto, StartContainerDto, StartLocalAppDto, UpdateLocalAppDto } from './functions.dto.js';
import { LocalAppsService } from './local-apps.service.js';
import { FunctionsConfigService } from './functions.config.js';

/** Los hosts viajan en el cuerpo: la lista vive en el workspace de la UI (buswatch-workspace.json). */
@Controller('api/functions')
export class FunctionsController {
  constructor(
    private readonly admin: FunctionsAdminService,
    private readonly docker: DockerOrchestratorService,
    private readonly local: LocalAppsService,
    private readonly hot: FunctionsConfigService,
  ) {}

  @Post('host/status')
  @HttpCode(200)
  status(@Body() host: FunctionHostDto) {
    return this.admin.hostStatus(host);
  }

  @Post('host/functions')
  @HttpCode(200)
  functions(@Body() host: FunctionHostDto) {
    return this.admin.listFunctions(host);
  }

  /** "Trigger Now" de Timer y disparo manual de cualquier trigger no HTTP. */
  @Post('invoke/admin')
  @HttpCode(200)
  invokeAdmin(@Body() body: InvokeAdminDto) {
    return this.admin.invokeAdmin(body, body.functionName, body.input);
  }

  @Post('invoke/http')
  @HttpCode(200)
  invokeHttp(@Body() body: InvokeHttpDto) {
    return this.admin.invokeHttp(body, body.method, body.path, body.headers, body.body);
  }

  /** Arranca el contenedor Docker del host (si la Function App corre en contenedor). */
  @Post('host/start-container')
  @HttpCode(200)
  async startContainer(@Body() body: StartContainerDto) {
    try {
      return await this.docker.containerAction(body.containerName, 'start');
    } catch (error) {
      throw new ServiceUnavailableException(
        `Could not start ${body.containerName}: ${error instanceof Error ? error.message : String(error)} (Docker endpoint ${this.docker.endpoint()})`,
      );
    }
  }

  // ── Function Apps locales por ruta ──

  @Get('apps')
  apps() {
    return this.local.list();
  }

  /** Qué tipo de proyecto hay en una ruta (sin registrarlo). */
  @Post('apps/detect')
  @HttpCode(200)
  detect(@Body() body: DetectPathDto) {
    return this.local.detect(body.path);
  }

  @Post('apps')
  createApp(@Body() body: CreateLocalAppDto) {
    return this.local.create(body);
  }

  @Put('apps/:id')
  updateApp(@Param('id', ParseUUIDPipe) id: string, @Body() body: UpdateLocalAppDto) {
    return this.local.update(id, body);
  }

  @Delete('apps/:id')
  @HttpCode(200)
  async removeApp(@Param('id', ParseUUIDPipe) id: string) {
    await this.local.remove(id);
    return { ok: true };
  }

  @Post('apps/:id/start')
  @HttpCode(200)
  startApp(@Param('id', ParseUUIDPipe) id: string, @Body() body: StartLocalAppDto) {
    return this.local.start(id, body);
  }

  @Post('apps/:id/stop')
  @HttpCode(200)
  stopApp(@Param('id', ParseUUIDPipe) id: string) {
    return this.local.stop(id);
  }

  @Post('apps/:id/restart')
  @HttpCode(200)
  restartApp(@Param('id', ParseUUIDPipe) id: string, @Body() body: StartLocalAppDto) {
    return this.local.restart(id, body);
  }

  /** Effective host variables with their source (Buswatch defaults, identity, local.settings.json, overrides). */
  @Get('apps/:id/settings')
  appSettings(@Param('id', ParseUUIDPipe) id: string) {
    return this.local.settings(id);
  }

  /** Key Vault secret names, for @Microsoft.KeyVault(SecretName=...) references. */
  @Get('keyvault/secrets')
  async keyVaultSecrets() {
    const base = this.hot.config.vaultUrl.replace(/\/+$/, '');
    const response = await fetch(`${base}/kv/secrets`, { signal: AbortSignal.timeout(3000) }).catch(() => undefined);
    if (!response?.ok) return [];
    const body = (await response.json()) as { value: Array<{ id: string }> };
    return body.value.map((item) => decodeURIComponent(item.id.split('/kv/secrets/')[1] ?? '')).filter(Boolean);
  }

  @Get('apps/:id/logs')
  appLogs(@Param('id', ParseUUIDPipe) id: string) {
    return { lines: this.local.logs(id) };
  }

  @Delete('apps/:id/logs')
  @HttpCode(200)
  clearAppLogs(@Param('id', ParseUUIDPipe) id: string) {
    this.local.clearLogs(id);
    return { ok: true };
  }
}
