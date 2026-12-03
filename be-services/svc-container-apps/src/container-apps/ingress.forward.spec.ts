import { createServer, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IngressService } from './ingress.service.js';

const telemetry = { context: () => ({ operationId: 'a'.repeat(32), id: 'b'.repeat(16), traceparent: `00-${'a'.repeat(32)}-${'b'.repeat(16)}-01` }), track: () => undefined };

/** Sends a raw HTTP/1.1 request and resolves with the raw response once the connection closes. */
function raw(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(request));
    let data = '';
    socket.setTimeout(3000, () => socket.destroy(new Error(`timeout; got: ${data}`)));
    socket.on('data', (chunk) => (data += chunk.toString('utf8')));
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
  });
}

describe('IngressService forwarding', () => {
  let upstream: Server;
  let ingress: IngressService;
  let port: number;

  beforeAll(async () => {
    // Echoes the body and the upgrade header it got, like a REST API that reads the body (DAB/Kestrel).
    upstream = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => res.writeHead(200, { 'content-type': 'application/json', connection: 'close' }).end(JSON.stringify({ body, upgrade: req.headers.upgrade ?? null })));
    });
    await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
    const free = createServer();
    await new Promise<void>((resolve) => free.listen(0, '127.0.0.1', resolve));
    port = (free.address() as AddressInfo).port;
    await new Promise<void>((resolve) => free.close(() => resolve()));
    ingress = new IngressService(telemetry as never);
    await ingress.open('app', port, [`127.0.0.1:${(upstream.address() as AddressInfo).port}`]);
  });

  afterAll(async () => {
    ingress.onModuleDestroy();
    await new Promise<void>((resolve) => upstream.close(() => resolve()));
  });

  it('forwards a plain POST body', async () => {
    const body = '{"anchor":"QR-1"}';
    const response = await raw(port, `POST /api/x HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`);
    expect(response).toContain('"body":"{\\"anchor\\":\\"QR-1\\"}"');
  });

  it('forwards the body of a POST that offers an h2c upgrade (java.net.http default), as plain HTTP/1.1', async () => {
    const body = '{"anchor":"QR-1"}';
    const response = await raw(
      port,
      `POST /api/x HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade, HTTP2-Settings\r\nUpgrade: h2c\r\nHTTP2-Settings: AAEAAEAAAAIAAAAAAAMAAAAAZAAEAQAAAAAFAABAAA\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`,
    );
    expect(response).toMatch(/^HTTP\/1\.1 200/);
    expect(response).toContain('"body":"{\\"anchor\\":\\"QR-1\\"}"');
    expect(response).toContain('"upgrade":null');
  });
});
