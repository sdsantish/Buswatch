import { BadRequestException, Injectable } from '@nestjs/common';
import { FunctionsConfigService } from './functions.config.js';
import type { FunctionHostDto } from './functions.dto.js';

export type TriggerKind = 'Timer' | 'HTTP' | 'ServiceBus' | 'Blob' | 'Queue' | 'EventGrid' | 'EventHub' | 'CosmosDB' | 'Other';

export interface FunctionBinding {
  name?: string;
  type: string;
  direction?: string;
  [key: string]: unknown;
}

export interface FunctionSummary {
  name: string;
  language?: string;
  isDisabled: boolean;
  trigger: TriggerKind;
  triggerType?: string;
  bindings: FunctionBinding[];
  /** Detalle según el trigger: cron, cola/topic, ruta de blob o ruta HTTP. */
  details: {
    schedule?: string;
    queueName?: string;
    topicName?: string;
    subscriptionName?: string;
    connection?: string;
    path?: string;
    container?: string;
    route?: string;
    methods?: string[];
    authLevel?: string;
  };
  invokeUrlTemplate?: string;
}

export interface HostStatus {
  status: 'Running' | 'Offline' | 'Error';
  state?: string;
  version?: string;
  processUptime?: number;
  latencyMs: number;
  error?: string;
  hint?: string;
  raw?: unknown;
}

export interface InvocationResult {
  statusCode: number;
  statusText: string;
  durationMs: number;
  headers: Record<string, string>;
  body: unknown;
  bodyKind: 'json' | 'text' | 'empty';
  size: number;
  error?: string;
}

const TRIGGERS: Record<string, TriggerKind> = {
  timertrigger: 'Timer',
  httptrigger: 'HTTP',
  servicebustrigger: 'ServiceBus',
  blobtrigger: 'Blob',
  queuetrigger: 'Queue',
  eventgridtrigger: 'EventGrid',
  eventhubtrigger: 'EventHub',
  cosmosdbtrigger: 'CosmosDB',
};

/**
 * Habla con los endpoints administrativos del runtime local de Azure Functions
 * (/admin/host/status, /admin/functions, /admin/functions/{name}) y con las funciones HTTP.
 * Las llamadas salen del backend: no hay bloqueos de CORS del navegador.
 */
@Injectable()
export class FunctionsAdminService {
  constructor(private readonly hot: FunctionsConfigService) {}

  private baseUrl(host: FunctionHostDto): string {
    return `http://${host.host}:${host.port}`;
  }

  private headers(host: FunctionHostDto, extra: Record<string, string> = {}): Record<string, string> {
    return { ...(host.masterKey ? { 'x-functions-key': host.masterKey } : {}), ...extra };
  }

  private describeError(error: unknown, host: FunctionHostDto): { error: string; hint?: string } {
    const cause = (error as { cause?: { code?: string } })?.cause?.code;
    if ((error as Error)?.name === 'TimeoutError') return { error: `Timed out after ${this.hot.config.requestTimeoutMs} ms` };
    if (cause === 'ECONNREFUSED') {
      return { error: `Nothing is listening on ${this.baseUrl(host)}`, hint: 'Start the Function App (func start / mvn azure-functions:run) or its container.' };
    }
    return { error: error instanceof Error ? error.message : String(error) };
  }

  async hostStatus(host: FunctionHostDto): Promise<HostStatus> {
    const started = Date.now();
    try {
      const response = await fetch(`${this.baseUrl(host)}/admin/host/status`, {
        headers: this.headers(host),
        signal: AbortSignal.timeout(this.hot.config.requestTimeoutMs),
      });
      const latencyMs = Date.now() - started;
      if (response.status === 401 || response.status === 403) {
        return { status: 'Error', latencyMs, error: `HTTP ${response.status}`, hint: 'The host requires the master key (_master) for /admin endpoints.' };
      }
      if (!response.ok) return { status: 'Error', latencyMs, error: `HTTP ${response.status}` };
      const raw = (await response.json()) as { state?: string; version?: string; processUptime?: number };
      return {
        status: raw.state && raw.state !== 'Running' ? 'Error' : 'Running',
        state: raw.state,
        version: raw.version,
        processUptime: raw.processUptime,
        latencyMs,
        raw,
      };
    } catch (error) {
      return { status: 'Offline', latencyMs: Date.now() - started, ...this.describeError(error, host) };
    }
  }

  async listFunctions(host: FunctionHostDto): Promise<FunctionSummary[]> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl(host)}/admin/functions`, {
        headers: this.headers(host),
        signal: AbortSignal.timeout(this.hot.config.requestTimeoutMs),
      });
    } catch (error) {
      throw new BadRequestException(this.describeError(error, host).error);
    }
    if (!response.ok) throw new BadRequestException(`/admin/functions answered HTTP ${response.status}`);
    // El runtime devuelve un array de FunctionMetadataResponse.
    const items = (await response.json()) as Array<{
      name: string;
      language?: string;
      isDisabled?: boolean;
      config?: { bindings?: FunctionBinding[]; disabled?: boolean };
      invoke_url_template?: string;
    }>;
    return (Array.isArray(items) ? items : []).map((item) => {
      const bindings = item.config?.bindings ?? [];
      const trigger = bindings.find((binding) => /trigger$/i.test(binding.type) && (binding.direction ?? 'in') === 'in');
      const kind: TriggerKind = trigger ? TRIGGERS[trigger.type.toLowerCase()] ?? 'Other' : 'Other';
      const str = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
      const path = str(trigger?.path);
      const methods = Array.isArray(trigger?.methods) ? (trigger.methods as string[]).map((method) => method.toUpperCase()) : undefined;
      return {
        name: item.name,
        language: item.language,
        isDisabled: Boolean(item.isDisabled ?? item.config?.disabled),
        trigger: kind,
        triggerType: trigger?.type,
        bindings,
        invokeUrlTemplate: item.invoke_url_template,
        details: {
          schedule: str(trigger?.schedule),
          queueName: str(trigger?.queueName),
          topicName: str(trigger?.topicName),
          subscriptionName: str(trigger?.subscriptionName),
          connection: str(trigger?.connection),
          path,
          container: path?.split('/')[0],
          route: kind === 'HTTP' ? httpRoute(item.invoke_url_template, str(trigger?.route) ?? item.name) : undefined,
          methods: kind === 'HTTP' ? methods ?? ['GET', 'POST'] : undefined,
          authLevel: str(trigger?.authLevel),
        },
      };
    });
  }

  /** POST /admin/functions/{name}: dispara cualquier función no HTTP (Timer, ServiceBus, Queue...). */
  invokeAdmin(host: FunctionHostDto, functionName: string, input = ''): Promise<InvocationResult> {
    return this.request(host, 'POST', `/admin/functions/${encodeURIComponent(functionName)}`, { 'content-type': 'application/json' }, JSON.stringify({ input }));
  }

  invokeHttp(host: FunctionHostDto, method: string, path: string, headers: Record<string, string> = {}, body?: string): Promise<InvocationResult> {
    return this.request(host, method, path, headers, ['GET', 'HEAD'].includes(method) ? undefined : body);
  }

  private async request(host: FunctionHostDto, method: string, path: string, headers: Record<string, string>, body?: string): Promise<InvocationResult> {
    const started = performance.now();
    try {
      const response = await fetch(`${this.baseUrl(host)}${path}`, {
        method,
        headers: this.headers(host, headers),
        body,
        signal: AbortSignal.timeout(this.hot.config.requestTimeoutMs),
      });
      const text = await response.text();
      const durationMs = Math.round(performance.now() - started);
      const responseHeaders = Object.fromEntries(response.headers.entries());
      let parsed: unknown = text;
      let bodyKind: InvocationResult['bodyKind'] = text ? 'text' : 'empty';
      if (text) {
        try {
          parsed = JSON.parse(text);
          bodyKind = 'json';
        } catch {
          // Texto plano.
        }
      }
      return { statusCode: response.status, statusText: response.statusText, durationMs, headers: responseHeaders, body: parsed, bodyKind, size: Buffer.byteLength(text) };
    } catch (error) {
      const { error: message } = this.describeError(error, host);
      return { statusCode: 0, statusText: 'Network error', durationMs: Math.round(performance.now() - started), headers: {}, body: message, bodyKind: 'text', size: 0, error: message };
    }
  }
}

/**
 * Path of an HTTP function as the host serves it. invoke_url_template already applies host.json's
 * extensions.http.routePrefix ("api" by default, "" or another value when the app changes it); without
 * it, the default prefix.
 */
export function httpRoute(invokeUrlTemplate: string | undefined, route: string): string {
  if (invokeUrlTemplate) {
    // Everything after the host: templates carry no query string, and '?' marks optional parameters ({id?}).
    const match = /^[a-z]+:\/\/[^/]+(.*)$/i.exec(invokeUrlTemplate);
    if (match) return match[1] || '/';
  }
  return `/api/${route.replace(/^\/+/, '')}`;
}
