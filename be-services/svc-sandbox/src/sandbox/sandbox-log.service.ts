import { Injectable } from '@nestjs/common';
import { RealtimeService } from '@buswatch/shared-backend';
import { SandboxConfigService } from './sandbox.config.js';

export interface TrafficEntry {
  id: string;
  at: string;
  direction: 'inbound' | 'outbound';
  integrationId?: string;
  namespace?: string;
  method: string;
  /** Inbound: ruta recibida (con query) · Outbound: URL destino. */
  url: string;
  status: number;
  /** Tiempo total medido (inbound incluye la latencia simulada). */
  durationMs: number;
  /** Latencia simulada aplicada (solo inbound). */
  latencyMs?: number;
  /** Escenario que respondió o webhook que se disparó. */
  source?: string;
  endpointId?: string;
  webhookId?: string;
  error?: string;
  requestHeaders: Record<string, string>;
  requestBody?: string;
  responseHeaders?: Record<string, string>;
  responseBody?: string;
}

@Injectable()
export class SandboxLogService {
  private entries: TrafficEntry[] = [];

  constructor(
    private readonly hot: SandboxConfigService,
    private readonly realtime: RealtimeService,
  ) {}

  add(entry: TrafficEntry): void {
    this.entries.push(entry);
    this.entries.splice(0, Math.max(0, this.entries.length - this.hot.config.logLimit));
    this.realtime.emit('sandbox', 'sandbox:traffic', { entry });
  }

  list(): TrafficEntry[] {
    return this.entries;
  }

  clear(): void {
    this.entries = [];
    this.realtime.emit('sandbox', 'sandbox:cleared', {});
  }
}

const PREVIEW = 64 * 1024;

export function bodyPreview(buffer: Buffer, contentType?: string): string | undefined {
  if (!buffer.length) return undefined;
  if (contentType && !/json|xml|text|form|javascript|yaml|graphql/i.test(contentType)) return `<${buffer.length} bytes of ${contentType}>`;
  const text = buffer.subarray(0, PREVIEW).toString('utf8');
  return buffer.length > PREVIEW ? `${text}\n… (${buffer.length - PREVIEW} more bytes)` : text;
}

export function headerRecord(source: Record<string, string | string[] | undefined> | Headers): Record<string, string> {
  if (source instanceof Headers) return Object.fromEntries(source.entries());
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value)]));
}
