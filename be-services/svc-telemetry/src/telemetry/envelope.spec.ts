import { gzipSync } from 'node:zlib';
import { parseDuration, parseTrackBody } from './envelope.js';

const tags = { 'ai.cloud.role': 'payments-api', 'ai.operation.id': 'op-1', 'ai.operation.parentId': '|op-1.a' };

const request = {
  name: 'Microsoft.ApplicationInsights.Request',
  time: '2026-11-30T10:00:00.000Z',
  iKey: 'k',
  tags,
  data: { baseType: 'RequestData', baseData: { id: 'r1', name: 'POST /pay', url: 'http://x/pay', duration: '00:00:01.2500000', responseCode: '201', success: true, properties: { tenant: 'contoso' } } },
};
const exception = {
  name: 'Microsoft.ApplicationInsights.Exception',
  time: '2026-11-30T10:00:01.000Z',
  tags,
  data: {
    baseType: 'ExceptionData',
    baseData: {
      severityLevel: 'Error',
      exceptions: [{ typeName: 'java.lang.IllegalStateException', message: 'boom', parsedStack: [{ level: 0, method: 'com.contoso.Pay.run', fileName: 'Pay.java', line: 42 }] }],
    },
  },
};
const trace = { name: 'Message', time: '2026-11-30T10:00:02.000Z', tags, data: { baseType: 'MessageData', baseData: { message: 'hello', severityLevel: 1 } } };

describe('parseTrackBody', () => {
  it('reads gzip NDJSON (Java/.NET/Node SDKs)', () => {
    const body = gzipSync([request, exception, trace].map((item) => JSON.stringify(item)).join('\n'));
    const result = parseTrackBody(body, 'gzip');
    expect(result.errors).toEqual([]);
    expect(result.received).toBe(3);
    expect(result.items.map((item) => item.kind)).toEqual(['request', 'exception', 'trace']);
    const [req, exc, msg] = result.items;
    expect(req).toMatchObject({ roleName: 'payments-api', operationId: 'op-1', parentId: '|op-1.a', durationMs: 1250, resultCode: '201', success: true, properties: { tenant: 'contoso' } });
    expect(exc.severity).toBe(3);
    expect(exc.summary).toBe('java.lang.IllegalStateException: boom');
    expect(exc.exceptions?.[0].stack).toContain('com.contoso.Pay.run (Pay.java:42)');
    expect(msg).toMatchObject({ severity: 1, message: 'hello' });
  });

  it('reads a plain JSON array and detects gzip without the header', () => {
    expect(parseTrackBody(Buffer.from(JSON.stringify([trace, trace]))).items).toHaveLength(2);
    expect(parseTrackBody(gzipSync(JSON.stringify(trace))).items).toHaveLength(1);
  });

  it('reports bad NDJSON lines but keeps the good ones', () => {
    const result = parseTrackBody(Buffer.from(`${JSON.stringify(trace)}\n{oops\n`));
    expect(result.items).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(result.received).toBe(2);
  });
});

describe('parseDuration', () => {
  it('parses Application Insights timespans', () => {
    expect(parseDuration('00:00:00.0123456')).toBeCloseTo(12.346, 3);
    expect(parseDuration('1.02:00:00')).toBe(93_600_000);
    expect(parseDuration(15)).toBe(15);
    expect(parseDuration('nope')).toBeUndefined();
  });
});
