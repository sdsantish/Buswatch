import { describe, expect, it } from 'vitest';
import { parseTrackBody } from './envelope.js';
import { ANONYMOUS_SOURCE, attributeSource, isMeaningfulRole, senderFromPath } from './source.js';

const envelope = (role?: string) => ({
  name: 'Message',
  time: '2026-12-03T10:00:00.000Z',
  tags: role ? { 'ai.cloud.role': role } : {},
  data: { baseType: 'MessageData', baseData: { message: 'hello', severityLevel: 1 } },
});
const parse = (...roles: Array<string | undefined>) => parseTrackBody(Buffer.from(JSON.stringify(roles.map(envelope))), undefined).items;

describe('telemetry sender', () => {
  it('is the role name the SDK reported', () => {
    const [item] = parse('payments-api');
    expect(item.source).toBe('payments-api');
    expect(item.sourceFrom).toBe('role');
  });

  it('is anonymous without a role name or with an OpenTelemetry placeholder', () => {
    for (const item of parse(undefined, 'unknown_service:java', 'unknown_service', '[contoso]/unknown_service:java', '  ')) {
      expect(item.source).toBe(ANONYMOUS_SOURCE);
      expect(item.sourceFrom).toBe('anonymous');
    }
    expect(isMeaningfulRole('unknown_services-api')).toBe(true);
  });

  it('is the app named by the per-app ingestion route, over any role name', () => {
    const items = attributeSource(parse('unknown_service:java', 'payments-api', undefined), senderFromPath('collections%20mngr'));
    expect(items.map((item) => [item.source, item.sourceFrom])).toEqual([
      ['collections mngr', 'endpoint'],
      ['collections mngr', 'endpoint'],
      ['collections mngr', 'endpoint'],
    ]);
    // The role name the SDK sent is kept for the inspector.
    expect(items[1].roleName).toBe('payments-api');
  });

  it('ignores unusable route names', () => {
    expect(senderFromPath(undefined)).toBeUndefined();
    expect(senderFromPath('%E0%A4%A')).toBeUndefined();
    expect(senderFromPath('a%0Ab')).toBeUndefined();
    expect(senderFromPath('x'.repeat(129))).toBeUndefined();
    const [item] = attributeSource(parse(undefined), undefined);
    expect(item.source).toBe(ANONYMOUS_SOURCE);
  });
});
