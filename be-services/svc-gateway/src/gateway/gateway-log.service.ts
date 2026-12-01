import { Injectable } from '@nestjs/common';
import { RealtimeService } from '@buswatch/shared-backend';
import { GatewayConfigService } from './gateway.config.js';

export type PolicyOutcome = 'ok' | 'no-route' | 'missing-key' | 'invalid-key' | 'missing-jwt' | 'invalid-jwt' | 'forbidden' | 'backend-error';

export interface TrafficEntry {
  id: string;
  at: string;
  method: string;
  /** Ruta entrante completa, con query. */
  path: string;
  apiId?: string;
  apiName?: string;
  /** URL real a la que se reenvió (si se llegó a reenviar). */
  targetUrl?: string;
  policy: PolicyOutcome;
  policyDetail: string;
  status: number;
  durationMs: number;
  /** Suscripción o appid del token que hizo la llamada. */
  consumer?: string;
  correlationId: string;
  requestHeaders: Record<string, string>;
  forwardedHeaders?: Record<string, string>;
  requestBody?: string;
  requestBodySize: number;
  responseHeaders?: Record<string, string>;
  responseBody?: string;
  responseBodySize?: number;
}

export interface TokenEntry {
  id: string;
  at: string;
  source: 'endpoint' | 'debugger' | 'msi';
  grantType: string;
  clientId?: string;
  appName?: string;
  scope?: string;
  audience?: string;
  status: number;
  error?: string;
  expiresAt?: string;
  /** El token emitido (solo en éxito), para abrirlo en el inspector. */
  token?: string;
}

/** Logs en memoria (anillo de logLimit entradas) del APIM y del endpoint de tokens, difundidos a la sala gateway. */
@Injectable()
export class GatewayLogService {
  private traffic: TrafficEntry[] = [];
  private tokens: TokenEntry[] = [];

  constructor(
    private readonly hot: GatewayConfigService,
    private readonly realtime: RealtimeService,
  ) {}

  addTraffic(entry: TrafficEntry): void {
    this.traffic.push(entry);
    this.traffic.splice(0, Math.max(0, this.traffic.length - this.hot.config.logLimit));
    this.realtime.emit('gateway', 'gateway:traffic', { entry });
  }

  addToken(entry: TokenEntry): void {
    this.tokens.push(entry);
    this.tokens.splice(0, Math.max(0, this.tokens.length - this.hot.config.logLimit));
    this.realtime.emit('gateway', 'gateway:token', { entry });
  }

  list() {
    return { traffic: this.traffic, tokens: this.tokens };
  }

  clear(kind: 'traffic' | 'tokens' | 'all'): void {
    if (kind !== 'tokens') this.traffic = [];
    if (kind !== 'traffic') this.tokens = [];
    this.realtime.emit('gateway', 'gateway:cleared', { kind });
  }
}
