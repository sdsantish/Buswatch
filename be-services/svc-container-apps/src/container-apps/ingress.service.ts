import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { connect, type Socket } from 'node:net';
import { RequestTelemetryService } from '@buswatch/shared-backend';

interface Listener {
  port: number;
  server?: Server;
  targets: string[];
  next: number;
  requests: number;
  errors: number;
  lastError?: string;
}

/** W3C baggage entry the ingress adds when the request carries x-api-key (the key's value is never copied). */
export const API_KEY_BAGGAGE = 'buswatch.apikey=present';

/**
 * Marks requests that came with x-api-key in their `baggage` header. Apps that propagate baggage (OpenTelemetry
 * with the baggage propagator) copy it to what they publish, e.g. the "baggage" application property of a Service
 * Bus message, so a subscription rule like `baggage LIKE '%buswatch.apikey=present%'` can tell the two paths apart.
 */
export function apiKeyBaggage(headers: IncomingMessage['headers']): { baggage?: string } {
  const key = headers['x-api-key'];
  if (!key || (Array.isArray(key) && !key.length)) return {};
  const current = [headers.baggage].flat().filter(Boolean).join(',');
  if (current.split(',').some((entry) => entry.split(';')[0].trim() === API_KEY_BAGGAGE)) return { baggage: current };
  return { baggage: current ? `${current},${API_KEY_BAGGAGE}` : API_KEY_BAGGAGE };
}

/** Only WebSocket upgrades are tunnelled; any other offer (h2c from java.net.http, TLS…) is served as HTTP/1.1. */
export function isWebSocketUpgrade(headers: IncomingMessage['headers']): boolean {
  return String(headers.upgrade ?? '')
    .toLowerCase()
    .split(',')
    .some((token) => token.trim() === 'websocket');
}

/**
 * Headers of a request forwarded as plain HTTP/1.1: drops an upgrade offer the replica must not act on
 * (Upgrade, HTTP2-Settings and those tokens in Connection), keeping everything else.
 */
export function withoutUpgradeOffer(headers: IncomingMessage['headers']): IncomingMessage['headers'] {
  if (!headers.upgrade && !headers['http2-settings']) return headers;
  const { upgrade: _upgrade, 'http2-settings': _settings, connection, ...rest } = headers;
  const tokens = String(connection ?? '')
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token && !/^(upgrade|http2-settings)$/i.test(token));
  return tokens.length ? { ...rest, connection: tokens.join(', ') } : rest;
}

export interface IngressInfo {
  port: number;
  listening: boolean;
  targets: number;
  requests: number;
  errors: number;
  lastError?: string;
}

/**
 * External ingress of each Container App: an HTTP listener on localhost:<hostPort> that spreads requests
 * round-robin over the running replicas of the active revision (each replica publishes its target port
 * on a random loopback port). Works for plain HTTP and WebSocket upgrades.
 */
@Injectable()
export class IngressService implements OnModuleDestroy {
  private readonly logger = new Logger(IngressService.name);
  private readonly listeners = new Map<string, Listener>();

  constructor(private readonly telemetry: RequestTelemetryService) {}

  onModuleDestroy(): void {
    for (const name of [...this.listeners.keys()]) this.close(name);
  }

  info(app: string): IngressInfo | undefined {
    const listener = this.listeners.get(app);
    if (!listener) return undefined;
    return { port: listener.port, listening: Boolean(listener.server?.listening), targets: listener.targets.length, requests: listener.requests, errors: listener.errors, lastError: listener.lastError };
  }

  async open(app: string, port: number, targets: string[]): Promise<void> {
    const current = this.listeners.get(app);
    if (current && current.port === port && current.server?.listening) {
      current.targets = targets;
      return;
    }
    this.close(app);
    const listener: Listener = { port, targets, next: 0, requests: 0, errors: 0 };
    this.listeners.set(app, listener);
    // A POST offering h2c (java.net.http's default over http://) must reach the replica with its body.
    const options = { shouldUpgradeCallback: (req: IncomingMessage) => isWebSocketUpgrade(req.headers) } as Parameters<typeof createServer>[0];
    const server = createServer(options, (req, res) => this.forward(app, listener, req, res));
    server.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => this.upgrade(listener, req, socket, head));
    await new Promise<void>((resolve) => {
      server.once('error', (error: NodeJS.ErrnoException) => {
        listener.lastError = error.code === 'EADDRINUSE' ? `Port ${port} is already in use on this machine` : error.message;
        this.logger.warn(`Ingress of ${app} could not listen: ${listener.lastError}`);
        resolve();
      });
      server.listen(port, () => {
        listener.server = server;
        this.logger.log(`Ingress of ${app} on http://localhost:${port} → ${targets.length} replica(s)`);
        resolve();
      });
    });
  }

  close(app: string): void {
    const listener = this.listeners.get(app);
    if (!listener) return;
    this.listeners.delete(app);
    listener.server?.close();
    listener.server?.closeAllConnections();
  }

  private pick(listener: Listener): { host: string; port: number } | undefined {
    if (!listener.targets.length) return undefined;
    const target = listener.targets[listener.next % listener.targets.length];
    listener.next += 1;
    const [host, port] = [target.slice(0, target.lastIndexOf(':')), Number(target.slice(target.lastIndexOf(':') + 1))];
    return { host, port };
  }

  private forward(app: string, listener: Listener, req: IncomingMessage, res: ServerResponse): void {
    listener.requests += 1;
    // Every request through the ingress is reported to Telemetry as the app's incoming request.
    const startedAt = Date.now();
    const trace = this.telemetry.context(req.headers);
    res.once('close', () =>
      this.telemetry.track({
        roleName: app,
        source: 'container-apps',
        method: req.method ?? 'GET',
        path: req.url ?? '/',
        url: `http://${req.headers.host ?? `localhost:${listener.port}`}${req.url ?? '/'}`,
        status: res.headersSent ? res.statusCode : 0,
        startedAt,
        durationMs: Date.now() - startedAt,
        headers: req.headers,
        trace,
        properties: { ingress: `localhost:${listener.port}` },
      }),
    );
    const target = this.pick(listener);
    if (!target) {
      listener.errors += 1;
      res.writeHead(503, { 'content-type': 'text/plain' });
      res.end(`Container App ${app} has no running replicas (scaled to 0 or still starting).`);
      return;
    }
    const outgoing = httpRequest(
      { host: target.host, port: target.port, method: req.method, path: req.url, headers: { ...withoutUpgradeOffer(req.headers), 'x-forwarded-host': req.headers.host ?? '', 'x-forwarded-proto': 'http', traceparent: trace.traceparent, ...apiKeyBaggage(req.headers) } },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.statusMessage, response.headers);
        response.pipe(res);
      },
    );
    outgoing.on('error', (error) => {
      listener.errors += 1;
      listener.lastError = `${target.host}:${target.port} ${error.message}`;
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'text/plain' });
        res.end(`Replica ${target.host}:${target.port} did not answer: ${error.message}`);
      } else res.destroy();
    });
    req.pipe(outgoing);
  }

  private upgrade(listener: Listener, req: IncomingMessage, socket: Socket, head: Buffer): void {
    listener.requests += 1;
    const target = this.pick(listener);
    if (!target) return void socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');
    // Node versions without shouldUpgradeCallback land here for any Upgrade header: a non-WebSocket offer is
    // tunnelled as a plain HTTP/1.1 request (offer removed, one request per connection).
    const websocket = isWebSocketUpgrade(req.headers);
    // Keep what the client sends while the upstream connects (the body of a POST may already be arriving).
    socket.pause();
    const upstream = connect(target.port, target.host, () => {
      const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
      for (let index = 0; index < req.rawHeaders.length; index += 2) {
        const name = req.rawHeaders[index];
        if (!websocket && /^(upgrade|http2-settings|connection)$/i.test(name)) continue;
        lines.push(`${name}: ${req.rawHeaders[index + 1]}`);
      }
      if (!websocket) lines.push('Connection: close');
      upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head.length) upstream.write(head);
      upstream.pipe(socket).pipe(upstream);
    });
    const fail = () => {
      listener.errors += 1;
      socket.destroy();
      upstream.destroy();
    };
    upstream.on('error', fail);
    socket.on('error', fail);
  }
}
