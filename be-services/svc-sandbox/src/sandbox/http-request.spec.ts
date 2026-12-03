import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { emptyRequest, environmentVars, executeRequest, migrateWebhook, prepareRequest, toCurl } from './http-request.js';
import type { HttpRequestDto } from './sandbox.dto.js';

const base = (patch: Partial<HttpRequestDto> = {}): HttpRequestDto => ({ ...emptyRequest('int-1'), ...patch });

describe('prepareRequest', () => {
  it('renders environment variables, auth and the JSON body', () => {
    const vars = environmentVars({ id: 'e', name: 'local', variables: [
      { key: 'host', value: 'http://localhost:18080', enabled: true },
      { key: 'token', value: 'abc', enabled: true },
      { key: 'off', value: 'x', enabled: false },
    ] });
    const prepared = prepareRequest(
      base({
        method: 'POST',
        url: '{{host}}/api/anchors?x={{off}}',
        headers: [{ key: 'X-Trace', value: '{{uuid}}', enabled: true }, { key: 'X-Skip', value: '1', enabled: false }],
        auth: { type: 'bearer', token: '{{token}}' },
        body: { mode: 'json', raw: '{"id":"{{request.body.id}}"}', form: [] },
      }),
      vars,
      { params: {}, query: {}, headers: {}, body: { id: 'A-1' } },
    );
    expect(prepared.url).toBe('http://localhost:18080/api/anchors?x={{off}}');
    expect(prepared.unresolved).toEqual(['off']);
    expect(prepared.headers.Authorization).toBe('Bearer abc');
    expect(prepared.headers['X-Trace']).toMatch(/^[0-9a-f-]{36}$/);
    expect(prepared.headers['X-Skip']).toBeUndefined();
    expect(prepared.headers['Content-Type']).toBe('application/json');
    expect(prepared.body).toBe('{"id":"A-1"}');
  });

  it('encodes form bodies, basic auth and API keys in the query', () => {
    const form = prepareRequest(base({ method: 'POST', body: { mode: 'urlencoded', raw: '', form: [{ key: 'a', value: 'b c', enabled: true }] }, auth: { type: 'basic', username: 'u', password: 'p' } }), {});
    expect(form.body).toBe('a=b+c');
    expect(form.headers.Authorization).toBe(`Basic ${Buffer.from('u:p').toString('base64')}`);
    const key = prepareRequest(base({ url: 'http://h/x?y=1', auth: { type: 'apikey', key: 'k', value: 'v w', addTo: 'query' } }), {});
    expect(key.url).toBe('http://h/x?y=1&k=v%20w');
    const get = prepareRequest(base({ method: 'GET', body: { mode: 'json', raw: '{}', form: [] } }), {});
    expect(get.body).toBeUndefined();
  });

  it('migrates legacy webhooks', () => {
    const migrated = migrateWebhook({ id: 'w', integrationId: 'i', name: 'n', method: 'POST', url: 'http://h', headers: { A: '1' }, body: '{"a":1}', createdAt: 't' });
    expect(migrated.headers).toEqual([{ key: 'A', value: '1', enabled: true }]);
    expect(migrated.body.mode).toBe('json');
  });

  it('builds a curl command', () => {
    expect(toCurl({ method: 'POST', url: 'http://h/x', headers: { A: "it's" }, body: '{}', unresolved: [] }, false)).toContain(`-H 'A: it'\\''s'`);
  });
});

describe('executeRequest', () => {
  let server: Server;
  let url: string;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/redirect') return void res.writeHead(302, { location: '/final' }).end();
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ method: req.method, path: req.url, body, auth: req.headers.authorization })));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it('sends and reads the response with timings', async () => {
    const result = await executeRequest({ method: 'POST', url: `${url}/echo`, headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' }, body: '{"a":1}', unresolved: [] }, { timeoutMs: 5000, followRedirects: true, verifyTls: true });
    expect(result.status).toBe(201);
    expect(JSON.parse(result.body.toString())).toEqual({ method: 'POST', path: '/echo', body: '{"a":1}', auth: 'Bearer t' });
    expect(result.timings.totalMs).toBeGreaterThanOrEqual(0);
  });

  it('follows redirects only when asked', async () => {
    const followed = await executeRequest({ method: 'GET', url: `${url}/redirect`, headers: {}, unresolved: [] }, { timeoutMs: 5000, followRedirects: true, verifyTls: true });
    expect(followed.status).toBe(201);
    expect(followed.redirects).toEqual([`${url}/final`]);
    const kept = await executeRequest({ method: 'GET', url: `${url}/redirect`, headers: {}, unresolved: [] }, { timeoutMs: 5000, followRedirects: false, verifyTls: true });
    expect(kept.status).toBe(302);
  });
});
