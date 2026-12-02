import { All, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Req, Res } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestTelemetryService } from '@buswatch/shared-backend';
import type { Request, Response } from 'express';
import { renderTemplate } from './matching.js';
import { SandboxConfigService } from './sandbox.config.js';
import { ActivateScenarioDto, ActiveEnvironmentDto, EndpointDto, EnvironmentDto, FolderDto, HttpRequestDto, ImportSandboxDto, IntegrationDto, SendDto } from './sandbox.dto.js';
import { SandboxSenderService } from './sandbox-sender.service.js';
import { SandboxLogService, bodyPreview, headerRecord, type TrafficEntry } from './sandbox-log.service.js';
import { SandboxStateService } from './sandbox-state.service.js';

/** main.ts registra /mock en rawBodyRoutes: el cuerpo llega como Buffer, tal cual lo envió el cliente. */
export const SANDBOX_RAW_ROUTES = ['/mock'];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Router de mocks: /mock/{namespace}/{ruta}. Elige el endpoint más específico, aplica la latencia del
 * escenario activo y responde (o corta la conexión si el escenario es de fallo de red).
 */
@Controller('mock')
export class MockController {
  constructor(
    private readonly state: SandboxStateService,
    private readonly log: SandboxLogService,
    private readonly hot: SandboxConfigService,
    private readonly telemetry: RequestTelemetryService,
    private readonly sender: SandboxSenderService,
  ) {}

  @All(['', '*path'])
  async handle(@Req() req: Request, @Res() res: Response) {
    const started = performance.now();
    const startedAt = Date.now();
    const url = new URL(req.originalUrl, 'http://sandbox.local');
    const [, , namespace = '', ...rest] = url.pathname.split('/');
    const path = `/${rest.join('/')}`;
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const requestHeaders = headerRecord(req.headers);
    const entry: TrafficEntry = {
      id: randomUUID(),
      at: new Date().toISOString(),
      direction: 'inbound',
      namespace,
      method: req.method,
      url: req.originalUrl,
      status: 0,
      durationMs: 0,
      requestHeaders,
      requestBody: bodyPreview(body, req.get('content-type')),
    };
    const finish = (status: number, headers: Record<string, string>, payload: string, extra: Partial<TrafficEntry> = {}) => {
      Object.assign(entry, extra, { status, responseHeaders: headers, responseBody: payload || undefined, durationMs: Math.round(performance.now() - started) });
      this.log.add(entry);
      // The mocked service's incoming request, in Telemetry under the integration's name.
      this.telemetry.track({
        roleName: integration ? `Mock · ${integration.name}` : `Mock · ${namespace || '(no namespace)'}`,
        source: 'sandbox',
        method: req.method,
        path: req.originalUrl,
        url: `${req.protocol}://${req.get('host') ?? 'localhost'}${req.originalUrl}`,
        status,
        startedAt,
        durationMs: entry.durationMs,
        headers: req.headers,
        properties: { namespace, ...(entry.source ? { scenario: entry.source } : {}), ...(entry.error ? { error: entry.error } : {}) },
      });
    };

    const { integration, match } = this.state.resolve(namespace, req.method, path);
    if (!integration) {
      const payload = JSON.stringify({ error: 'namespace_not_found', message: `No integration uses namespace "${namespace}"` });
      res.status(404).type('application/json').send(payload);
      return finish(404, { 'content-type': 'application/json' }, payload, { source: 'no namespace' });
    }
    entry.integrationId = integration.id;
    if (!match) {
      const payload = JSON.stringify({ error: 'route_not_found', message: `No mock for ${req.method} ${path} in ${integration.name}` });
      res.status(404).type('application/json').send(payload);
      return finish(404, { 'content-type': 'application/json' }, payload, { source: 'no route' });
    }

    const { endpoint, params } = match;
    const scenario = endpoint.scenarios.find((item) => item.id === endpoint.activeScenarioId) ?? endpoint.scenarios[0];
    const latencyMs = Math.min(scenario.latencyMs, this.hot.config.maxLatencyMs);
    entry.endpointId = endpoint.id;
    entry.source = scenario.name;
    entry.latencyMs = latencyMs;
    if (latencyMs > 0) await sleep(latencyMs);

    if (scenario.mode === 'close') {
      // Fallo de red: sin respuesta HTTP; el cliente ve ECONNRESET / socket hang up.
      req.socket.destroy();
      return finish(0, {}, '', { error: 'Connection closed by scenario' });
    }

    let parsedBody: unknown = undefined;
    const text = body.toString('utf8');
    try {
      parsedBody = text ? JSON.parse(text) : undefined;
    } catch {
      parsedBody = text;
    }
    const context = { params, query: Object.fromEntries(url.searchParams.entries()), headers: Object.fromEntries(Object.entries(requestHeaders).map(([key, value]) => [key.toLowerCase(), value])), body: parsedBody };
    const payload = renderTemplate(scenario.body, context);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(scenario.headers)) headers[key] = renderTemplate(value, context);
    if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type') && payload) {
      headers['content-type'] = /^\s*[[{]/.test(payload) ? 'application/json' : 'text/plain; charset=utf-8';
    }
    headers['x-buswatch-scenario'] = scenario.name.replace(/[^\x20-\x7e]/g, '?');
    res.status(scenario.status);
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
    res.send(req.method === 'HEAD' ? undefined : payload);
    finish(scenario.status, headers, payload);
    // Like the real provider notifying back (e.g. Minka calling the listeners): after the response.
    this.sender.fireCallbacks(scenario.callbacks, context, scenario.name);
  }
}

@Controller('api/sandbox')
export class SandboxAdminController {
  constructor(
    private readonly state: SandboxStateService,
    private readonly log: SandboxLogService,
    private readonly sender: SandboxSenderService,
  ) {}

  /** Incluye la URL base de los mocks vista por quien llama (para copiar URLs completas). */
  @Get('state')
  getState(@Req() req: Request) {
    return { ...this.state.get(), mockBase: `${req.protocol}://${req.get('x-forwarded-host') ?? req.get('host')}/mock` };
  }

  @Put('state')
  replace(@Body() dto: ImportSandboxDto) {
    return this.state.replace(dto);
  }

  @Post('integrations')
  createIntegration(@Body() dto: IntegrationDto) {
    return this.state.saveIntegration(dto);
  }

  @Put('integrations/:id')
  updateIntegration(@Param('id') id: string, @Body() dto: IntegrationDto) {
    return this.state.saveIntegration(dto, id);
  }

  @Delete('integrations/:id')
  deleteIntegration(@Param('id') id: string) {
    return this.state.deleteIntegration(id);
  }

  @Post('endpoints')
  createEndpoint(@Body() dto: EndpointDto) {
    return this.state.saveEndpoint(dto);
  }

  @Put('endpoints/:id')
  updateEndpoint(@Param('id') id: string, @Body() dto: EndpointDto) {
    return this.state.saveEndpoint(dto, id);
  }

  /** Cambio rápido del escenario activo (dropdown de la lista). */
  @Patch('endpoints/:id/active')
  activate(@Param('id') id: string, @Body() dto: ActivateScenarioDto) {
    return this.state.activate(id, dto.scenarioId);
  }

  @Delete('endpoints/:id')
  deleteEndpoint(@Param('id') id: string) {
    return this.state.deleteEndpoint(id);
  }

  @Post('requests')
  createRequest(@Body() dto: HttpRequestDto) {
    return this.state.saveRequest(dto);
  }

  @Put('requests/:id')
  updateRequest(@Param('id') id: string, @Body() dto: HttpRequestDto) {
    return this.state.saveRequest(dto, id);
  }

  @Delete('requests/:id')
  deleteRequest(@Param('id') id: string) {
    return this.state.deleteRequest(id);
  }

  @Post('folders')
  createFolder(@Body() dto: FolderDto) {
    return this.state.saveFolder(dto);
  }

  @Put('folders/:id')
  updateFolder(@Param('id') id: string, @Body() dto: FolderDto) {
    return this.state.saveFolder(dto, id);
  }

  @Delete('folders/:id')
  deleteFolder(@Param('id') id: string) {
    return this.state.deleteFolder(id);
  }

  @Post('environments')
  createEnvironment(@Body() dto: EnvironmentDto) {
    return this.state.saveEnvironment(dto);
  }

  @Put('environments/:id')
  updateEnvironment(@Param('id') id: string, @Body() dto: EnvironmentDto) {
    return this.state.saveEnvironment(dto, id);
  }

  @Delete('environments/:id')
  deleteEnvironment(@Param('id') id: string) {
    return this.state.deleteEnvironment(id);
  }

  /** Environment whose variables apply to sends and callbacks (null = none). */
  @Put('environments-active')
  activateEnvironment(@Body() dto: ActiveEnvironmentDto) {
    return this.state.activateEnvironment(dto.id ?? null);
  }

  /** Sends a request (saved or a draft) from the backend: no CORS, local CA trusted. */
  @Post('send')
  @HttpCode(200)
  send(@Body() dto: SendDto) {
    const saved = dto.requestId ? this.state.get().requests.find((item) => item.id === dto.requestId) : undefined;
    return this.sender.send(dto.request, { requestId: saved?.id, environmentId: dto.environmentId });
  }

  @Get('logs')
  logs() {
    return this.log.list();
  }

  @Delete('logs')
  @HttpCode(200)
  clear() {
    this.log.clear();
    return { ok: true };
  }
}
