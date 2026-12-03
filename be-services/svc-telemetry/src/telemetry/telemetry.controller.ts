import { Controller, Delete, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type { Request, Response } from 'express';
import { parseTrackBody } from './envelope.js';
import { parseOtlp, type OtlpSignal } from './otlp.js';
import { attributeSource, senderFromPath } from './source.js';
import { TelemetryBufferService } from './telemetry-buffer.service.js';
import { TelemetryConfigService } from './telemetry.config.js';

/**
 * Rutas de ingesta con el mismo contrato que Application Insights. El SDK construye la URL como
 * {IngestionEndpoint}/v2/track (o v2.1); con IngestionEndpoint=http://host:4000/ai también se aceptan.
 * main.ts las registra en rawBodyRoutes para recibir el Buffer sin parsear.
 */
export const TELEMETRY_INGEST_ROUTES = ['/v2/track', '/v2.1/track', '/ai/v2/track', '/ai/v2.1/track', '/ai/app/:app/v2/track', '/ai/app/:app/v2.1/track'];

/**
 * OTLP/HTTP (protobuf or JSON): OTEL_EXPORTER_OTLP_ENDPOINT=http://host:4000 with OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
 * (the exporters append /v1/traces and /v1/logs). /v1/metrics is accepted so exporters don't retry, but not stored.
 */
export const OTLP_INGEST_ROUTES = [
  '/v1/traces',
  '/v1/logs',
  '/v1/metrics',
  '/otlp/v1/traces',
  '/otlp/v1/logs',
  '/otlp/v1/metrics',
  '/otlp/app/:app/v1/traces',
  '/otlp/app/:app/v1/logs',
  '/otlp/app/:app/v1/metrics',
];
// The /ai/app/:app and /otlp/app/:app routes are the ones Buswatch gives each Function App and Container App it
// runs (IngestionEndpoint=…/ai/app/<name>/, OTEL_EXPORTER_OTLP_ENDPOINT=…/otlp/app/<name>), so Telemetry knows
// who sent each item even when the SDK reports no role name.

export const TELEMETRY_RAW_ROUTES = [...TELEMETRY_INGEST_ROUTES, ...OTLP_INGEST_ROUTES];

export class ListQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50_000)
  limit?: number;
}

@Controller()
export class TelemetryIngestController {
  constructor(private readonly buffer: TelemetryBufferService) {}

  @Post(TELEMETRY_INGEST_ROUTES)
  ingest(@Req() req: Request, @Res() res: Response) {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? ''));
    const result = parseTrackBody(body, req.get('content-encoding'));
    this.buffer.add(attributeSource(result.items, senderFromPath(req.params.app as string | undefined)), result.errors.length);
    // Respuesta estándar del Breeze endpoint: los SDK la usan para decidir reintentos.
    res.status(result.errors.length && !result.items.length ? 400 : result.errors.length ? 206 : 200).json({
      itemsReceived: result.received,
      itemsAccepted: result.items.length,
      errors: result.errors,
    });
  }

  @Post(OTLP_INGEST_ROUTES)
  otlp(@Req() req: Request, @Res() res: Response) {
    const signal = req.path.split('/').pop() as OtlpSignal | 'metrics';
    const json = /json/i.test(req.get('content-type') ?? '');
    // Export*ServiceResponse: an empty message means everything was accepted.
    const ok = () => (json ? res.status(200).json({}) : res.status(200).type('application/x-protobuf').end());
    if (signal === 'metrics') return ok();
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? ''));
    const result = parseOtlp(signal, body, req.get('content-type'), req.get('content-encoding'));
    this.buffer.add(attributeSource(result.items, senderFromPath(req.params.app as string | undefined)), result.errors.length);
    if (result.errors.length) return res.status(400).json({ code: 3, message: result.errors[0].message });
    return ok();
  }
}

@Controller('api/telemetry')
export class TelemetryController {
  constructor(
    private readonly buffer: TelemetryBufferService,
    private readonly hot: TelemetryConfigService,
  ) {}

  @Get('events')
  events(@Query() query: ListQueryDto) {
    return this.buffer.list(query.limit);
  }

  @Delete('events')
  @HttpCode(200)
  clear() {
    return { removed: this.buffer.clear() };
  }

  /** Endpoint de ingesta y connection string listos para copiar, más contadores del receptor. */
  @Get('receiver')
  receiver(@Req() req: Request) {
    const { publicBaseUrl, instrumentationKey } = this.hot.config;
    const base = (publicBaseUrl || `${req.protocol}://${req.get('x-forwarded-host') ?? req.get('host')}`).replace(/\/+$/, '');
    const ingestionEndpoint = `${base}/ai/`;
    return {
      ingestionEndpoint,
      trackUrl: `${base}/ai/v2/track`,
      // LiveEndpoint local: evita que los SDK abran Live Metrics contra Azure con una clave falsa.
      connectionString: `InstrumentationKey=${instrumentationKey};IngestionEndpoint=${ingestionEndpoint};LiveEndpoint=${base}/live/`,
      // OpenTelemetry apps: OTEL_EXPORTER_OTLP_ENDPOINT with OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf (or http/json).
      otlpEndpoint: base,
      stats: this.buffer.snapshot(),
    };
  }
}
