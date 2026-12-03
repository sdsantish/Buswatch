import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseOtlp, severityLevel } from './otlp.js';

// Minimal protobuf writer to build OTLP requests as the exporters send them.
const varint = (value: bigint | number): number[] => {
  let v = BigInt(value);
  const out: number[] = [];
  do {
    let byte = Number(v & 0x7fn);
    v >>= 7n;
    if (v) byte |= 0x80;
    out.push(byte);
  } while (v);
  return out;
};
const tag = (field: number, wire: number) => varint((field << 3) | wire);
const bytes = (field: number, data: Uint8Array | number[]) => [...tag(field, 2), ...varint(data.length), ...data];
const str = (field: number, value: string) => bytes(field, [...Buffer.from(value, 'utf8')]);
const num = (field: number, value: number) => [...tag(field, 0), ...varint(value)];
const fixed64 = (field: number, value: bigint) => {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value);
  return [...tag(field, 1), ...buf];
};
const hexBytes = (field: number, hex: string) => bytes(field, [...Buffer.from(hex, 'hex')]);
const attr = (key: string, value: string | number) => bytes(9, [...str(1, key), ...bytes(2, typeof value === 'string' ? str(1, value) : num(3, value))]);
const resourceAttr = (key: string, value: string) => bytes(1, [...str(1, key), ...bytes(2, str(1, value))]);

const TRACE = '2f7443d8c35c11ec8f254bcacd347fdc';
const START = 1_764_705_704_285_000_000n;

function span(fields: number[]): number[] {
  return bytes(2, fields);
}

function traces(...spans: number[][]): Buffer {
  const resource = bytes(1, [...resourceAttr('service.name', 'orders-listener'), ...resourceAttr('host.name', 'orders-listener--rev002-1')]);
  const scope = bytes(1, [...str(1, 'io.quarkus.opentelemetry'), ...str(2, '3.40')]);
  return Buffer.from(bytes(1, [...resource, ...bytes(2, [...scope, ...spans.flat()])]));
}

describe('parseOtlp (protobuf traces)', () => {
  const server = span([
    ...hexBytes(1, TRACE),
    ...hexBytes(2, 'c131f013ea3d206c'),
    ...hexBytes(4, 'f78d6b495879d9e8'),
    ...str(5, 'POST /webhook/public/v1/effects/collections/merchants/{merchantCode}/anchor-proofs-added'),
    ...num(6, 2),
    ...fixed64(7, START),
    ...fixed64(8, START + 22_000_000n),
    ...attr('http.request.method', 'POST'),
    ...attr('url.path', '/webhook/public/v1/effects/collections/merchants/STORE01/anchor-proofs-added'),
    ...attr('http.response.status_code', 202),
  ]);
  const producer = span([
    ...hexBytes(1, TRACE),
    ...hexBytes(2, '3a1fa288ea82d89e'),
    ...hexBytes(4, 'c131f013ea3d206c'),
    ...str(5, 'ServiceBus.send'),
    ...num(6, 4),
    ...fixed64(7, START + 5_000_000n),
    ...fixed64(8, START + 20_000_000n),
    ...attr('messaging.system', 'servicebus'),
    ...attr('messaging.destination.name', 'topic-payments-events'),
    ...bytes(15, [...str(2, 'boom'), ...num(3, 2)]),
    ...bytes(11, [...fixed64(1, START + 19_000_000n), ...str(2, 'exception'), ...bytes(3, [...str(1, 'exception.type'), ...bytes(2, str(1, 'java.io.IOException'))]), ...bytes(3, [...str(1, 'exception.message'), ...bytes(2, str(1, 'link closed'))])]),
  ]);

  it('maps a server span to a request of the service, in its operation', () => {
    const result = parseOtlp('traces', traces(server), 'application/x-protobuf', undefined);
    expect(result.errors).toEqual([]);
    const [request] = result.items;
    expect(request).toMatchObject({
      kind: 'request',
      roleName: 'orders-listener',
      roleInstance: 'orders-listener--rev002-1',
      operationId: TRACE,
      parentId: 'f78d6b495879d9e8',
      itemId: 'c131f013ea3d206c',
      resultCode: '202',
      success: true,
      durationMs: 22,
      url: 'http://localhost/webhook/public/v1/effects/collections/merchants/STORE01/anchor-proofs-added',
    });
    expect(request.time).toBe(new Date(Number(START / 1_000_000n)).toISOString());
  });

  it('maps a producer span to a failed Service Bus dependency plus its exception', () => {
    const result = parseOtlp('traces', gzipSync(traces(producer)), 'application/x-protobuf', 'gzip');
    const [dependency, exception] = result.items;
    expect(dependency).toMatchObject({ kind: 'dependency', dependencyType: 'Azure Service Bus', target: 'topic-payments-events', success: false, parentId: 'c131f013ea3d206c', durationMs: 15 });
    expect(exception).toMatchObject({ kind: 'exception', operationId: TRACE, parentId: '3a1fa288ea82d89e', summary: 'java.io.IOException: link closed' });
  });

  it('rejects a body that is not OTLP protobuf', () => {
    const result = parseOtlp('traces', Buffer.from([0x0a, 0xff]), 'application/x-protobuf', undefined);
    expect(result.items).toEqual([]);
    expect(result.errors[0].message).toMatch(/Invalid OTLP protobuf traces/);
  });
});

describe('parseOtlp (JSON logs)', () => {
  it('maps log records to traces with severity and correlation', () => {
    const body = {
      resourceLogs: [
        {
          resource: { attributes: [{ key: 'service.name', value: { stringValue: 'ledger-listener' } }] },
          scopeLogs: [
            {
              scope: { name: 'com.contoso.webhook' },
              logRecords: [
                { timeUnixNano: String(START), severityNumber: 9, severityText: 'INFO', body: { stringValue: 'Event received' }, traceId: TRACE, spanId: 'c131f013ea3d206c', attributes: [{ key: 'handle', value: { stringValue: 'evt_order_1' } }] },
                { timeUnixNano: String(START), severityNumber: 13, body: { stringValue: 'Failed to export' } },
              ],
            },
          ],
        },
      ],
    };
    const result = parseOtlp('logs', Buffer.from(JSON.stringify(body)), 'application/json', undefined);
    expect(result.items.map((item) => [item.kind, item.severity, item.message])).toEqual([
      ['trace', 1, 'Event received'],
      ['trace', 2, 'Failed to export'],
    ]);
    expect(result.items[0]).toMatchObject({ roleName: 'ledger-listener', operationId: TRACE, parentId: 'c131f013ea3d206c', properties: { handle: 'evt_order_1' } });
  });

  it('maps OTLP severity numbers', () => {
    expect([1, 5, 9, 13, 17, 21].map((n) => severityLevel(n, ''))).toEqual(['Verbose', 'Verbose', 'Information', 'Warning', 'Error', 'Critical']);
    expect(severityLevel(0, 'SEVERE')).toBe('Error');
  });
});
