import { gunzipSync, inflateSync } from 'node:zlib';
import { ANONYMOUS_SOURCE, isMeaningfulRole } from './source.js';

/**
 * Parser del protocolo de ingesta de Application Insights (POST /v2/track y /v2.1/track).
 * Los SDK envían un array JSON, un único Envelope o NDJSON (un Envelope por línea), opcionalmente
 * comprimido con gzip. Todo lo que se muestra en la UI sale de aquí: nada se inventa.
 */

export type TelemetryKind = 'trace' | 'exception' | 'dependency' | 'request' | 'event' | 'metric' | 'pageview' | 'availability' | 'other';

export interface TelemetryException {
  typeName?: string;
  message?: string;
  stack?: string;
  outerId?: string;
}

export interface TelemetryItem {
  /** Id local, único en el buffer. */
  id: string;
  /** Momento en que lo recibió Buswatch (ISO). */
  receivedAt: string;
  /** time del Envelope (ISO, del emisor). */
  time: string;
  kind: TelemetryKind;
  /** name del Envelope, p. ej. Microsoft.ApplicationInsights.Request. */
  envelopeName: string;
  baseType?: string;
  iKey?: string;
  /** Who sent it (see source.ts): the Buswatch app, the SDK's role name, or "anonymous". */
  source: string;
  /** endpoint = per-app ingestion route · role = ai.cloud.role / service.name · anonymous = unknown. */
  sourceFrom: 'endpoint' | 'role' | 'anonymous';
  roleName?: string;
  roleInstance?: string;
  operationId?: string;
  parentId?: string;
  operationName?: string;
  sdkVersion?: string;
  /** 0 Verbose · 1 Information · 2 Warning · 3 Error · 4 Critical (traces y excepciones). */
  severity?: number;
  /** Resumen de una línea para la lista. */
  summary: string;
  message?: string;
  exceptions?: TelemetryException[];
  /** Dependencias y requests. */
  name?: string;
  dependencyType?: string;
  target?: string;
  data?: string;
  url?: string;
  durationMs?: number;
  resultCode?: string;
  success?: boolean;
  /** Id del request/dependency (RequestData.id / RemoteDependencyData.id). */
  itemId?: string;
  properties: Record<string, string>;
  measurements?: Record<string, number>;
  metrics?: Array<{ name: string; value: number; count?: number }>;
  tags: Record<string, string>;
  raw: unknown;
}

export interface ParseResult {
  items: TelemetryItem[];
  received: number;
  errors: Array<{ index: number; statusCode: number; message: string }>;
}

const KIND_BY_BASE_TYPE: Record<string, TelemetryKind> = {
  MessageData: 'trace',
  ExceptionData: 'exception',
  RemoteDependencyData: 'dependency',
  RequestData: 'request',
  EventData: 'event',
  MetricData: 'metric',
  PageViewData: 'pageview',
  PageViewPerfData: 'pageview',
  AvailabilityData: 'availability',
};

const SEVERITY: Record<string, number> = { verbose: 0, information: 1, warning: 2, error: 3, critical: 4 };

/** Descomprime según Content-Encoding o, si no viene, por la firma gzip (1f 8b). */
export function decodeBody(body: Buffer, contentEncoding?: string): string {
  const encoding = contentEncoding?.toLowerCase().trim();
  if (encoding === 'gzip' || (!encoding && body.length > 2 && body[0] === 0x1f && body[1] === 0x8b)) return gunzipSync(body).toString('utf8');
  if (encoding === 'deflate') return inflateSync(body).toString('utf8');
  return body.toString('utf8');
}

/** Devuelve cada Envelope sin interpretar: array JSON, objeto único o NDJSON. */
export function splitEnvelopes(text: string): { envelopes: unknown[]; errors: ParseResult['errors'] } {
  const trimmed = text.trim();
  if (!trimmed) return { envelopes: [], errors: [] };
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return { envelopes: Array.isArray(parsed) ? parsed : [parsed], errors: [] };
  } catch {
    // NDJSON: un Envelope por línea.
  }
  const envelopes: unknown[] = [];
  const errors: ParseResult['errors'] = [];
  trimmed.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      envelopes.push(JSON.parse(line));
    } catch (error) {
      errors.push({ index, statusCode: 400, message: `Line ${index + 1} is not JSON: ${(error as Error).message}` });
    }
  });
  return { envelopes, errors };
}

/** "d.hh:mm:ss.fffffff", "hh:mm:ss.fff" o un número de ms. */
export function parseDuration(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return undefined;
  const match = /^(?:(\d+)\.)?(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return undefined;
  const [, days = '0', hours, minutes, seconds, fraction = '0'] = match;
  const seconds_ = Number(days) * 86_400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction}`);
  return Math.round(seconds_ * 1_000_000) / 1000;
}

function severityOf(value: unknown): number | undefined {
  if (typeof value === 'number') return value >= 0 && value <= 4 ? value : undefined;
  if (typeof value === 'string') return SEVERITY[value.toLowerCase()] ?? (/^\d$/.test(value) ? Number(value) : undefined);
  return undefined;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : typeof value === 'number' ? String(value) : undefined;
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, typeof item === 'string' ? item : JSON.stringify(item)]));
}

function exceptionsOf(baseData: Record<string, unknown>): TelemetryException[] {
  const list = Array.isArray(baseData.exceptions) ? (baseData.exceptions as Array<Record<string, unknown>>) : [];
  return list.map((exception) => {
    let stack = str(exception.stack);
    if (!stack && Array.isArray(exception.parsedStack)) {
      stack = (exception.parsedStack as Array<Record<string, unknown>>)
        .map((frame) => `   at ${str(frame.method) ?? '?'}${frame.fileName ? ` (${String(frame.fileName)}${frame.line ? `:${String(frame.line)}` : ''})` : ''}${frame.assembly && !frame.fileName ? ` [${String(frame.assembly)}]` : ''}`)
        .join('\n');
    }
    return { typeName: str(exception.typeName), message: str(exception.message), stack, outerId: str(exception.outerId) };
  });
}

let sequence = 0;

export function normalizeEnvelope(raw: unknown, receivedAt: string): TelemetryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const envelope = raw as Record<string, unknown>;
  const data = (envelope.data ?? {}) as Record<string, unknown>;
  const baseType = str(data.baseType);
  const baseData = (data.baseData ?? {}) as Record<string, unknown>;
  const tags = stringRecord(envelope.tags);
  const envelopeName = str(envelope.name) ?? baseType ?? 'unknown';
  const kind: TelemetryKind = (baseType ? KIND_BY_BASE_TYPE[baseType] : undefined) ?? 'other';

  const item: TelemetryItem = {
    id: `${Date.now().toString(36)}-${(sequence++).toString(36)}`,
    receivedAt,
    time: str(envelope.time) ?? receivedAt,
    kind,
    envelopeName,
    baseType,
    iKey: str(envelope.iKey),
    // From the role name; attributeSource() replaces it when the ingestion route names the app.
    source: isMeaningfulRole(tags['ai.cloud.role']) ? tags['ai.cloud.role'] : ANONYMOUS_SOURCE,
    sourceFrom: isMeaningfulRole(tags['ai.cloud.role']) ? 'role' : 'anonymous',
    roleName: tags['ai.cloud.role'],
    roleInstance: tags['ai.cloud.roleInstance'],
    operationId: tags['ai.operation.id'],
    parentId: tags['ai.operation.parentId'],
    operationName: tags['ai.operation.name'],
    sdkVersion: tags['ai.internal.sdkVersion'],
    summary: envelopeName,
    properties: stringRecord(baseData.properties),
    tags,
    raw,
  };
  if (baseData.measurements && typeof baseData.measurements === 'object') item.measurements = baseData.measurements as Record<string, number>;

  switch (kind) {
    case 'trace':
      item.message = str(baseData.message);
      item.severity = severityOf(baseData.severityLevel);
      item.summary = item.message ?? '(empty message)';
      break;
    case 'exception': {
      item.exceptions = exceptionsOf(baseData);
      item.severity = severityOf(baseData.severityLevel) ?? 3;
      const first = item.exceptions[0];
      item.message = first?.message;
      item.summary = first ? `${first.typeName ?? 'Exception'}: ${first.message ?? ''}`.trim() : 'Exception';
      break;
    }
    case 'dependency':
      item.name = str(baseData.name);
      item.dependencyType = str(baseData.type);
      item.target = str(baseData.target);
      item.data = str(baseData.data);
      item.durationMs = parseDuration(baseData.duration);
      item.resultCode = str(baseData.resultCode);
      item.success = typeof baseData.success === 'boolean' ? baseData.success : undefined;
      item.itemId = str(baseData.id);
      item.summary = [item.dependencyType, item.target, item.name].filter(Boolean).join(' · ') || 'Dependency';
      break;
    case 'request':
      item.name = str(baseData.name);
      item.url = str(baseData.url);
      item.durationMs = parseDuration(baseData.duration);
      item.resultCode = str(baseData.responseCode);
      item.success = typeof baseData.success === 'boolean' ? baseData.success : undefined;
      item.itemId = str(baseData.id);
      item.summary = item.name ?? item.url ?? 'Request';
      break;
    case 'event':
      item.name = str(baseData.name);
      item.summary = item.name ?? 'Event';
      break;
    case 'metric': {
      const metrics = Array.isArray(baseData.metrics) ? (baseData.metrics as Array<Record<string, unknown>>) : [];
      item.metrics = metrics.map((metric) => ({ name: str(metric.name) ?? '?', value: Number(metric.value), count: typeof metric.count === 'number' ? metric.count : undefined }));
      item.summary = item.metrics.map((metric) => `${metric.name} = ${Number.isFinite(metric.value) ? Number(metric.value.toFixed(3)) : metric.value}`).join(', ') || 'Metric';
      break;
    }
    case 'pageview':
    case 'availability':
      item.name = str(baseData.name);
      item.url = str(baseData.url);
      item.durationMs = parseDuration(baseData.duration);
      item.success = typeof baseData.success === 'boolean' ? baseData.success : undefined;
      item.summary = item.name ?? item.url ?? envelopeName;
      break;
    default:
      break;
  }
  return item;
}

export function parseTrackBody(body: Buffer, contentEncoding?: string): ParseResult {
  let text: string;
  try {
    text = decodeBody(body, contentEncoding);
  } catch (error) {
    return { items: [], received: 0, errors: [{ index: 0, statusCode: 400, message: `Could not decompress the body: ${(error as Error).message}` }] };
  }
  const { envelopes, errors } = splitEnvelopes(text);
  const receivedAt = new Date().toISOString();
  const items: TelemetryItem[] = [];
  envelopes.forEach((envelope, index) => {
    const item = normalizeEnvelope(envelope, receivedAt);
    if (item) items.push(item);
    else errors.push({ index, statusCode: 400, message: 'Envelope is not an object' });
  });
  return { items, received: envelopes.length + errors.filter((error) => error.message.startsWith('Line')).length, errors };
}
