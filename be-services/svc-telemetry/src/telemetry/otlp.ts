import { gunzipSync } from 'node:zlib';
import { normalizeEnvelope, type ParseResult, type TelemetryItem } from './envelope.js';

/**
 * OTLP/HTTP receiver (POST /v1/traces and /v1/logs, protobuf or JSON, optionally gzip). Spans and log records
 * become Application Insights envelopes, as the Azure Monitor OpenTelemetry exporter maps them, so the Telemetry
 * module shows them next to what arrives at /v2/track:
 *
 * - SERVER and CONSUMER spans → RequestData; CLIENT, PRODUCER and INTERNAL spans → RemoteDependencyData.
 * - "exception" span events → ExceptionData; log records → MessageData.
 * - service.name → cloud role, trace id → operation id, parent span id → parent id.
 */

type AnyValue = string | number | boolean | null | AnyValue[] | { [key: string]: AnyValue };
type Attributes = Record<string, AnyValue>;

interface OtlpSpan {
  traceId: string;
  spanId: string;
  parentSpanId: string;
  name: string;
  kind: number;
  startNs: bigint;
  endNs: bigint;
  attributes: Attributes;
  events: Array<{ timeNs: bigint; name: string; attributes: Attributes }>;
  status: { code: number; message: string };
}

interface OtlpLog {
  timeNs: bigint;
  observedNs: bigint;
  severityNumber: number;
  severityText: string;
  body: AnyValue;
  attributes: Attributes;
  traceId: string;
  spanId: string;
}

interface Scoped<T> {
  resource: Attributes;
  scope: { name: string; version: string };
  items: T[];
}

// ---------------------------------------------------------------- protobuf wire format

class Reader {
  private pos = 0;
  constructor(private readonly buf: Uint8Array) {}

  get done(): boolean {
    return this.pos >= this.buf.length;
  }

  varint(): bigint {
    let result = 0n;
    let shift = 0n;
    for (;;) {
      if (this.pos >= this.buf.length) throw new Error('Truncated varint');
      const byte = this.buf[this.pos++];
      result |= BigInt(byte & 0x7f) << shift;
      if (!(byte & 0x80)) return result;
      shift += 7n;
    }
  }

  fixed64(): bigint {
    const view = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    this.pos += 8;
    return view.getBigUint64(0, true);
  }

  double(): number {
    const view = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 8);
    this.pos += 8;
    return view.getFloat64(0, true);
  }

  bytes(): Uint8Array {
    const length = Number(this.varint());
    if (this.pos + length > this.buf.length) throw new Error('Truncated field');
    const slice = this.buf.subarray(this.pos, this.pos + length);
    this.pos += length;
    return slice;
  }

  /** Iterates the fields of a message: [field number, wire type]. */
  *fields(): Generator<[number, number]> {
    while (!this.done) {
      const tag = Number(this.varint());
      yield [tag >>> 3, tag & 7];
    }
  }

  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.bytes();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`Unsupported wire type ${wire}`);
  }
}

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString('utf8');
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const signed = (value: bigint) => Number(BigInt.asIntN(64, value));

function pbAnyValue(buf: Uint8Array): AnyValue {
  const reader = new Reader(buf);
  let value: AnyValue = null;
  for (const [field, wire] of reader.fields()) {
    if (field === 1 && wire === 2) value = text(reader.bytes());
    else if (field === 2 && wire === 0) value = reader.varint() !== 0n;
    else if (field === 3 && wire === 0) value = signed(reader.varint());
    else if (field === 4 && wire === 1) value = reader.double();
    else if (field === 5 && wire === 2) {
      const list: AnyValue[] = [];
      const inner = new Reader(reader.bytes());
      for (const [f, w] of inner.fields()) if (f === 1 && w === 2) list.push(pbAnyValue(inner.bytes()));
      else inner.skip(w);
      value = list;
    } else if (field === 6 && wire === 2) {
      const inner = new Reader(reader.bytes());
      const map: Attributes = {};
      for (const [f, w] of inner.fields()) if (f === 1 && w === 2) Object.assign(map, pbKeyValue(inner.bytes()));
      else inner.skip(w);
      value = map;
    } else if (field === 7 && wire === 2) value = Buffer.from(reader.bytes()).toString('base64');
    else reader.skip(wire);
  }
  return value;
}

function pbKeyValue(buf: Uint8Array): Attributes {
  const reader = new Reader(buf);
  let key = '';
  let value: AnyValue = null;
  for (const [field, wire] of reader.fields()) {
    if (field === 1 && wire === 2) key = text(reader.bytes());
    else if (field === 2 && wire === 2) value = pbAnyValue(reader.bytes());
    else reader.skip(wire);
  }
  return key ? { [key]: value } : {};
}

/** Resource (1: attributes) and InstrumentationScope (1: name, 2: version). */
function pbResource(buf: Uint8Array): Attributes {
  const reader = new Reader(buf);
  const attributes: Attributes = {};
  for (const [field, wire] of reader.fields()) if (field === 1 && wire === 2) Object.assign(attributes, pbKeyValue(reader.bytes()));
  else reader.skip(wire);
  return attributes;
}

function pbScope(buf: Uint8Array): { name: string; version: string } {
  const reader = new Reader(buf);
  const scope = { name: '', version: '' };
  for (const [field, wire] of reader.fields()) {
    if (field === 1 && wire === 2) scope.name = text(reader.bytes());
    else if (field === 2 && wire === 2) scope.version = text(reader.bytes());
    else reader.skip(wire);
  }
  return scope;
}

function pbSpan(buf: Uint8Array): OtlpSpan {
  const reader = new Reader(buf);
  const span: OtlpSpan = { traceId: '', spanId: '', parentSpanId: '', name: '', kind: 0, startNs: 0n, endNs: 0n, attributes: {}, events: [], status: { code: 0, message: '' } };
  for (const [field, wire] of reader.fields()) {
    if (field === 1 && wire === 2) span.traceId = hex(reader.bytes());
    else if (field === 2 && wire === 2) span.spanId = hex(reader.bytes());
    else if (field === 4 && wire === 2) span.parentSpanId = hex(reader.bytes());
    else if (field === 5 && wire === 2) span.name = text(reader.bytes());
    else if (field === 6 && wire === 0) span.kind = Number(reader.varint());
    else if (field === 7 && wire === 1) span.startNs = reader.fixed64();
    else if (field === 8 && wire === 1) span.endNs = reader.fixed64();
    else if (field === 9 && wire === 2) Object.assign(span.attributes, pbKeyValue(reader.bytes()));
    else if (field === 11 && wire === 2) {
      const inner = new Reader(reader.bytes());
      const event = { timeNs: 0n, name: '', attributes: {} as Attributes };
      for (const [f, w] of inner.fields()) {
        if (f === 1 && w === 1) event.timeNs = inner.fixed64();
        else if (f === 2 && w === 2) event.name = text(inner.bytes());
        else if (f === 3 && w === 2) Object.assign(event.attributes, pbKeyValue(inner.bytes()));
        else inner.skip(w);
      }
      span.events.push(event);
    } else if (field === 15 && wire === 2) {
      const inner = new Reader(reader.bytes());
      for (const [f, w] of inner.fields()) {
        if (f === 2 && w === 2) span.status.message = text(inner.bytes());
        else if (f === 3 && w === 0) span.status.code = Number(inner.varint());
        else inner.skip(w);
      }
    } else reader.skip(wire);
  }
  return span;
}

function pbLog(buf: Uint8Array): OtlpLog {
  const reader = new Reader(buf);
  const log: OtlpLog = { timeNs: 0n, observedNs: 0n, severityNumber: 0, severityText: '', body: null, attributes: {}, traceId: '', spanId: '' };
  for (const [field, wire] of reader.fields()) {
    if (field === 1 && wire === 1) log.timeNs = reader.fixed64();
    else if (field === 11 && wire === 1) log.observedNs = reader.fixed64();
    else if (field === 2 && wire === 0) log.severityNumber = Number(reader.varint());
    else if (field === 3 && wire === 2) log.severityText = text(reader.bytes());
    else if (field === 5 && wire === 2) log.body = pbAnyValue(reader.bytes());
    else if (field === 6 && wire === 2) Object.assign(log.attributes, pbKeyValue(reader.bytes()));
    else if (field === 9 && wire === 2) log.traceId = hex(reader.bytes());
    else if (field === 10 && wire === 2) log.spanId = hex(reader.bytes());
    else reader.skip(wire);
  }
  return log;
}

/** ExportTraceServiceRequest / ExportLogsServiceRequest: resource_* (1) → resource (1), scope_* (2) → scope (1), items (2). */
function pbExport<T>(buf: Uint8Array, item: (bytes: Uint8Array) => T): Array<Scoped<T>> {
  const out: Array<Scoped<T>> = [];
  const top = new Reader(buf);
  for (const [field, wire] of top.fields()) {
    if (field !== 1 || wire !== 2) {
      top.skip(wire);
      continue;
    }
    const resourceReader = new Reader(top.bytes());
    let resource: Attributes = {};
    const scopes: Array<{ scope: { name: string; version: string }; items: T[] }> = [];
    for (const [f, w] of resourceReader.fields()) {
      if (f === 1 && w === 2) resource = pbResource(resourceReader.bytes());
      else if (f === 2 && w === 2) {
        const scopeReader = new Reader(resourceReader.bytes());
        const entry = { scope: { name: '', version: '' }, items: [] as T[] };
        for (const [sf, sw] of scopeReader.fields()) {
          if (sf === 1 && sw === 2) entry.scope = pbScope(scopeReader.bytes());
          else if (sf === 2 && sw === 2) entry.items.push(item(scopeReader.bytes()));
          else scopeReader.skip(sw);
        }
        scopes.push(entry);
      } else resourceReader.skip(w);
    }
    for (const entry of scopes) out.push({ resource, ...entry });
  }
  return out;
}

// ---------------------------------------------------------------- OTLP/JSON

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const nanos = (value: unknown): bigint => {
  try {
    return typeof value === 'string' || typeof value === 'number' ? BigInt(value) : 0n;
  } catch {
    return 0n;
  }
};
/** OTLP/JSON ids are hex; some exporters send base64 (the proto3 JSON default). */
const jsonId = (value: unknown): string => {
  if (typeof value !== 'string' || !value) return '';
  return /^[0-9a-fA-F]+$/.test(value) && (value.length === 32 || value.length === 16) ? value.toLowerCase() : Buffer.from(value, 'base64').toString('hex');
};

function jsonAnyValue(value: unknown): AnyValue {
  const v = (value ?? {}) as Json;
  if ('stringValue' in v) return String(v.stringValue);
  if ('boolValue' in v) return Boolean(v.boolValue);
  if ('intValue' in v) return Number(v.intValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('arrayValue' in v) return list((v.arrayValue as Json)?.values).map(jsonAnyValue);
  if ('kvlistValue' in v) return jsonAttributes((v.kvlistValue as Json)?.values);
  if ('bytesValue' in v) return String(v.bytesValue);
  return null;
}

function jsonAttributes(value: unknown): Attributes {
  return Object.fromEntries(list(value).map((entry) => [String(entry.key ?? ''), jsonAnyValue(entry.value)]));
}

function jsonExport<T>(body: Json, resourceKey: string, scopeKey: string, itemsKey: string, item: (json: Json) => T): Array<Scoped<T>> {
  return list(body[resourceKey]).flatMap((resourceEntry) =>
    list(resourceEntry[scopeKey]).map((scopeEntry) => {
      const scope = (scopeEntry.scope ?? {}) as Json;
      return {
        resource: jsonAttributes((resourceEntry.resource as Json | undefined)?.attributes),
        scope: { name: String(scope.name ?? ''), version: String(scope.version ?? '') },
        items: list(scopeEntry[itemsKey]).map(item),
      };
    }),
  );
}

const jsonSpan = (json: Json): OtlpSpan => ({
  traceId: jsonId(json.traceId),
  spanId: jsonId(json.spanId),
  parentSpanId: jsonId(json.parentSpanId),
  name: String(json.name ?? ''),
  kind: Number(json.kind ?? 0),
  startNs: nanos(json.startTimeUnixNano),
  endNs: nanos(json.endTimeUnixNano),
  attributes: jsonAttributes(json.attributes),
  events: list(json.events).map((event) => ({ timeNs: nanos(event.timeUnixNano), name: String(event.name ?? ''), attributes: jsonAttributes(event.attributes) })),
  status: { code: Number((json.status as Json | undefined)?.code ?? 0), message: String((json.status as Json | undefined)?.message ?? '') },
});

const jsonLog = (json: Json): OtlpLog => ({
  timeNs: nanos(json.timeUnixNano),
  observedNs: nanos(json.observedTimeUnixNano),
  severityNumber: Number(json.severityNumber ?? 0),
  severityText: String(json.severityText ?? ''),
  body: jsonAnyValue(json.body),
  attributes: jsonAttributes(json.attributes),
  traceId: jsonId(json.traceId),
  spanId: jsonId(json.spanId),
});

// ---------------------------------------------------------------- mapping to Application Insights envelopes

const SPAN_KIND = ['UNSPECIFIED', 'INTERNAL', 'SERVER', 'CLIENT', 'PRODUCER', 'CONSUMER'];

const asText = (value: AnyValue | undefined): string | undefined => (value === undefined || value === null ? undefined : typeof value === 'string' ? value : JSON.stringify(value));
const first = (attributes: Attributes, ...keys: string[]): string | undefined => {
  for (const key of keys) {
    const value = asText(attributes[key]);
    if (value) return value;
  }
  return undefined;
};

const iso = (ns: bigint): string => (ns > 0n ? new Date(Number(ns / 1_000_000n)).toISOString() : new Date().toISOString());
const durationMs = (start: bigint, end: bigint): number => (end > start ? Number(end - start) / 1e6 : 0);
const flatten = (attributes: Attributes): Record<string, string> => Object.fromEntries(Object.entries(attributes).map(([key, value]) => [key, asText(value) ?? '']));

function tagsOf(resource: Attributes, scope: { name: string; version: string }, traceId: string, parentId: string): Record<string, string> {
  const tags: Record<string, string> = {};
  const role = first(resource, 'service.name');
  const namespace = first(resource, 'service.namespace');
  if (role) tags['ai.cloud.role'] = namespace ? `[${namespace}]/${role}` : role;
  const instance = first(resource, 'service.instance.id', 'host.name', 'k8s.pod.name');
  if (instance) tags['ai.cloud.roleInstance'] = instance;
  if (traceId) tags['ai.operation.id'] = traceId;
  if (parentId) tags['ai.operation.parentId'] = parentId;
  const sdk = [first(resource, 'telemetry.sdk.name') ?? 'opentelemetry', first(resource, 'telemetry.sdk.language'), first(resource, 'telemetry.sdk.version')].filter(Boolean).join(':');
  tags['ai.internal.sdkVersion'] = `otlp:${sdk}${scope.name ? ` (${scope.name})` : ''}`;
  return tags;
}

function requestUrl(attributes: Attributes): string | undefined {
  const full = first(attributes, 'url.full', 'http.url');
  if (full) return full;
  const path = first(attributes, 'url.path', 'http.target');
  if (!path) return undefined;
  const scheme = first(attributes, 'url.scheme', 'http.scheme') ?? 'http';
  const host = first(attributes, 'server.address', 'http.host', 'net.host.name') ?? 'localhost';
  const port = first(attributes, 'server.port', 'net.host.port');
  const query = first(attributes, 'url.query');
  return `${scheme}://${host}${port ? `:${port}` : ''}${path}${query ? `?${query}` : ''}`;
}

function dependencyType(span: OtlpSpan): string {
  const a = span.attributes;
  const db = first(a, 'db.system.name', 'db.system');
  if (db) return db;
  const messaging = first(a, 'messaging.system');
  if (messaging) return messaging === 'servicebus' || messaging === 'eventhubs' ? `Azure ${messaging === 'servicebus' ? 'Service Bus' : 'Event Hubs'}` : messaging;
  if (first(a, 'http.request.method', 'http.method')) return 'HTTP';
  if (first(a, 'rpc.system')) return first(a, 'rpc.system')!;
  return span.kind === 1 ? 'InProc' : SPAN_KIND[span.kind] ?? 'Dependency';
}

function dependencyTarget(span: OtlpSpan): string | undefined {
  const a = span.attributes;
  const host = first(a, 'server.address', 'net.peer.name', 'peer.service', 'db.name', 'db.namespace');
  const port = first(a, 'server.port', 'net.peer.port');
  const destination = first(a, 'messaging.destination.name', 'messaging.destination');
  if (destination) return host ? `${host}/${destination}` : destination;
  return host ? `${host}${port && !['80', '443'].includes(port) ? `:${port}` : ''}` : undefined;
}

function spanEnvelopes(resource: Attributes, scope: { name: string; version: string }, span: OtlpSpan): Json[] {
  const status = first(span.attributes, 'http.response.status_code', 'http.status_code', 'rpc.grpc.status_code');
  const failed = span.status.code === 2;
  const properties = { ...flatten(span.attributes), 'otel.span.kind': SPAN_KIND[span.kind] ?? String(span.kind), ...(scope.name ? { 'otel.scope.name': scope.name } : {}), ...(span.status.message ? { 'otel.status.message': span.status.message } : {}) };
  const isRequest = span.kind === 2 || span.kind === 5;
  const tags = tagsOf(resource, scope, span.traceId, span.parentSpanId);
  if (isRequest) tags['ai.operation.name'] = span.name;
  const envelopes: Json[] = [
    {
      name: isRequest ? 'Microsoft.ApplicationInsights.Request' : 'Microsoft.ApplicationInsights.RemoteDependency',
      time: iso(span.startNs),
      tags,
      data: isRequest
        ? { baseType: 'RequestData', baseData: { id: span.spanId, name: span.name, url: requestUrl(span.attributes), duration: durationMs(span.startNs, span.endNs), responseCode: status ?? (failed ? '500' : '0'), success: !failed, properties } }
        : {
            baseType: 'RemoteDependencyData',
            baseData: {
              id: span.spanId,
              name: span.name,
              type: dependencyType(span),
              target: dependencyTarget(span),
              data: first(span.attributes, 'url.full', 'http.url', 'db.query.text', 'db.statement'),
              duration: durationMs(span.startNs, span.endNs),
              resultCode: status ?? '',
              success: !failed,
              properties,
            },
          },
    },
  ];
  // Exceptions recorded on the span (span.recordException) belong to its operation, under the span.
  for (const event of span.events.filter((item) => item.name === 'exception')) {
    envelopes.push({
      name: 'Microsoft.ApplicationInsights.Exception',
      time: iso(event.timeNs),
      tags: tagsOf(resource, scope, span.traceId, span.spanId),
      data: {
        baseType: 'ExceptionData',
        baseData: {
          severityLevel: 'Error',
          exceptions: [{ typeName: first(event.attributes, 'exception.type') ?? 'Exception', message: first(event.attributes, 'exception.message') ?? '', stack: first(event.attributes, 'exception.stacktrace') }],
          properties: { ...flatten(event.attributes), 'otel.span.name': span.name },
        },
      },
    });
  }
  return envelopes;
}

/** OTLP severity number (1..24) → Application Insights severity level. */
export function severityLevel(severityNumber: number, severityText: string): string {
  if (severityNumber >= 21) return 'Critical';
  if (severityNumber >= 17) return 'Error';
  if (severityNumber >= 13) return 'Warning';
  if (severityNumber >= 9) return 'Information';
  if (severityNumber >= 1) return 'Verbose';
  const text_ = severityText.toLowerCase();
  if (/fatal|crit/.test(text_)) return 'Critical';
  if (/err|severe/.test(text_)) return 'Error';
  if (/warn/.test(text_)) return 'Warning';
  if (/debug|trace|fine/.test(text_)) return 'Verbose';
  return 'Information';
}

function logEnvelopes(resource: Attributes, scope: { name: string; version: string }, log: OtlpLog): Json[] {
  const exceptionType = first(log.attributes, 'exception.type');
  const tags = tagsOf(resource, scope, log.traceId, log.spanId);
  const time = iso(log.timeNs || log.observedNs);
  const properties = { ...flatten(log.attributes), ...(scope.name ? { 'otel.scope.name': scope.name } : {}), ...(log.severityText ? { 'otel.severity.text': log.severityText } : {}) };
  if (exceptionType) {
    return [
      {
        name: 'Microsoft.ApplicationInsights.Exception',
        time,
        tags,
        data: { baseType: 'ExceptionData', baseData: { severityLevel: severityLevel(log.severityNumber, log.severityText), exceptions: [{ typeName: exceptionType, message: first(log.attributes, 'exception.message') ?? asText(log.body) ?? '', stack: first(log.attributes, 'exception.stacktrace') }], properties } },
      },
    ];
  }
  return [{ name: 'Microsoft.ApplicationInsights.Message', time, tags, data: { baseType: 'MessageData', baseData: { message: asText(log.body) ?? '', severityLevel: severityLevel(log.severityNumber, log.severityText), properties } } }];
}

// ---------------------------------------------------------------- entry point

export type OtlpSignal = 'traces' | 'logs';

export function parseOtlp(signal: OtlpSignal, body: Buffer, contentType: string | undefined, contentEncoding: string | undefined): ParseResult & { json: boolean } {
  const json = /json/i.test(contentType ?? '');
  let payload = body;
  try {
    if (contentEncoding?.toLowerCase().includes('gzip') || (body.length > 2 && body[0] === 0x1f && body[1] === 0x8b)) payload = gunzipSync(body);
  } catch (error) {
    return { json, items: [], received: 0, errors: [{ index: 0, statusCode: 400, message: `Could not decompress the body: ${(error as Error).message}` }] };
  }
  let envelopes: Json[];
  try {
    if (signal === 'traces') {
      const groups = json ? jsonExport((JSON.parse(payload.toString('utf8') || '{}') as Json) ?? {}, 'resourceSpans', 'scopeSpans', 'spans', jsonSpan) : pbExport(payload, pbSpan);
      envelopes = groups.flatMap((group) => group.items.flatMap((span) => spanEnvelopes(group.resource, group.scope, span)));
    } else {
      const groups = json ? jsonExport((JSON.parse(payload.toString('utf8') || '{}') as Json) ?? {}, 'resourceLogs', 'scopeLogs', 'logRecords', jsonLog) : pbExport(payload, pbLog);
      envelopes = groups.flatMap((group) => group.items.flatMap((log) => logEnvelopes(group.resource, group.scope, log)));
    }
  } catch (error) {
    return { json, items: [], received: 0, errors: [{ index: 0, statusCode: 400, message: `Invalid OTLP ${json ? 'JSON' : 'protobuf'} ${signal} payload: ${(error as Error).message}` }] };
  }
  const receivedAt = new Date().toISOString();
  const items = envelopes.map((envelope) => normalizeEnvelope(envelope, receivedAt)).filter((item): item is TelemetryItem => item !== null);
  return { json, items, received: envelopes.length, errors: [] };
}
