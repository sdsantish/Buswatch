import { randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

/** W3C ids of a request: the operation, the caller's span and this request's own span. */
export interface TraceContext {
  operationId: string;
  parentId?: string;
  id: string;
  /** traceparent to send downstream so the next hop is a child of this request. */
  traceparent: string;
}

/** A request that went through Buswatch on its way to a service (ingress, APIM, mock). */
export interface TrackedRequest {
  /** Service that received the request: shown as the cloud role in Telemetry. */
  roleName: string;
  /** Which Buswatch component saw it (container-apps, apim, sandbox). */
  source: string;
  method: string;
  /** Path and query as received. */
  path: string;
  /** Full URL as the caller used it. */
  url: string;
  status: number;
  startedAt: number;
  durationMs: number;
  headers: IncomingHttpHeaders;
  properties?: Record<string, string>;
  /** Ids from context(), when the caller also propagates them downstream. */
  trace?: TraceContext;
}

const FLUSH_MS = 500;
const MAX_QUEUE = 2_000;
const TRACEPARENT = /^[\da-f]{2}-([\da-f]{32})-([\da-f]{16})-[\da-f]{2}$/i;
const TRACE_ID = /^[\da-f]{32}$/i;

function header(headers: IncomingHttpHeaders, name: string): string | undefined {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/** d.hh:mm:ss.fffffff, the duration format of the Application Insights schema. */
function aiDuration(ms: number): string {
  const total = Math.max(0, ms);
  const pad = (value: number, size = 2) => String(value).padStart(size, '0');
  const days = Math.floor(total / 86_400_000);
  const hours = Math.floor((total % 86_400_000) / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1_000);
  const fraction = Math.round((total % 1_000) * 10_000);
  return `${days}.${pad(hours)}:${pad(minutes)}:${pad(seconds)}.${pad(fraction, 7)}`;
}

/**
 * Reports the requests Buswatch proxies as Application Insights RequestData, through the same
 * ingestion endpoint the SDKs use (/v2/track), so they show up in Telemetry even when the service has no
 * SDK. Correlates with the caller through traceparent (W3C) or Request-Id, like the SDKs do.
 * Fire and forget: batched, and dropped (with one warning) when Telemetry is not reachable.
 */
@Injectable()
export class RequestTelemetryService implements OnModuleDestroy {
  private readonly logger = new Logger(RequestTelemetryService.name);
  private queue: unknown[] = [];
  private timer?: NodeJS.Timeout;
  private warned = false;

  private get endpoint(): string {
    const base = process.env.BUSWATCH_TELEMETRY_URL || process.env.BUSWATCH_SELF_URL || `http://127.0.0.1:${process.env.PORT ?? 4000}`;
    return `${base.replace(/\/+$/, '')}/v2/track`;
  }

  onModuleDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
    void this.flush();
  }

  /** Continues the caller's trace (traceparent or Request-Id) or starts a new one. */
  context(headers: IncomingHttpHeaders): TraceContext {
    const traceparent = TRACEPARENT.exec(header(headers, 'traceparent') ?? '');
    const requestId = header(headers, 'request-id');
    const legacy = requestId?.replace(/^\|/, '').split('.')[0];
    const operationId = (traceparent?.[1] ?? (legacy && TRACE_ID.test(legacy) ? legacy : undefined) ?? randomBytes(16).toString('hex')).toLowerCase();
    const id = randomBytes(8).toString('hex');
    return { operationId, parentId: traceparent?.[2] ?? requestId, id, traceparent: `00-${operationId}-${id}-01` };
  }

  track(request: TrackedRequest): void {
    const { operationId, parentId, id } = request.trace ?? this.context(request.headers);
    const name = `${request.method} ${request.path.split('?')[0] || '/'}`;
    const optional = (key: string): Record<string, string> => {
      const value = header(request.headers, key);
      return value ? { [key]: value } : {};
    };
    this.queue.push({
      name: 'Microsoft.ApplicationInsights.Request',
      time: new Date(request.startedAt).toISOString(),
      iKey: '00000000-0000-0000-0000-000000000000',
      tags: {
        'ai.cloud.role': request.roleName,
        'ai.cloud.roleInstance': `buswatch-${request.source}`,
        'ai.operation.id': operationId,
        ...(parentId ? { 'ai.operation.parentId': parentId } : {}),
        'ai.operation.name': name,
        'ai.internal.sdkVersion': `buswatch-${request.source}:1`,
      },
      data: {
        baseType: 'RequestData',
        baseData: {
          ver: 2,
          id,
          name,
          duration: aiDuration(request.durationMs),
          responseCode: String(request.status || 0),
          success: request.status > 0 && request.status < 400,
          url: request.url,
          properties: {
            'buswatch.source': request.source,
            ...optional('x-request-id'),
            ...optional('x-correlation-id'),
            ...request.properties,
          },
        },
      },
    });
    if (this.queue.length > MAX_QUEUE) this.queue.splice(0, this.queue.length - MAX_QUEUE);
    this.timer ??= setTimeout(() => void this.flush(), FLUSH_MS);
  }

  private async flush(): Promise<void> {
    this.timer = undefined;
    if (!this.queue.length) return;
    const batch = this.queue;
    this.queue = [];
    try {
      const response = await fetch(this.endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(batch) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      this.warned = false;
    } catch (error) {
      if (!this.warned) this.logger.warn(`Request telemetry not delivered to ${this.endpoint}: ${error instanceof Error ? error.message : String(error)}`);
      this.warned = true;
    }
  }
}
