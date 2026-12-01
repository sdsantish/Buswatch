import { Controller, Delete, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import type { Request, Response } from 'express';
import { parseTrackBody } from './envelope.js';
import { TelemetryBufferService } from './telemetry-buffer.service.js';
import { TelemetryConfigService } from './telemetry.config.js';

/**
 * Rutas de ingesta con el mismo contrato que Application Insights. El SDK construye la URL como
 * {IngestionEndpoint}/v2/track (o v2.1); con IngestionEndpoint=http://host:4000/ai también se aceptan.
 * main.ts las registra en rawBodyRoutes para recibir el Buffer sin parsear.
 */
export const TELEMETRY_INGEST_ROUTES = ['/v2/track', '/v2.1/track', '/ai/v2/track', '/ai/v2.1/track'];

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
    this.buffer.add(result.items, result.errors.length);
    // Respuesta estándar del Breeze endpoint: los SDK la usan para decidir reintentos.
    res.status(result.errors.length && !result.items.length ? 400 : result.errors.length ? 206 : 200).json({
      itemsReceived: result.received,
      itemsAccepted: result.items.length,
      errors: result.errors,
    });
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
      stats: this.buffer.snapshot(),
    };
  }
}
