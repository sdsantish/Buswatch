import { All, Controller, Req, Res } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RequestTelemetryService } from '@buswatch/shared-backend';
import type { Request, Response } from 'express';
import { EntraService } from './entra.service.js';
import { GatewayConfigService } from './gateway.config.js';
import { GatewayLogService, type PolicyOutcome, type TrafficEntry } from './gateway-log.service.js';
import { GatewayStateService } from './gateway-state.service.js';

/** main.ts registra /apim en rawBodyRoutes: el cuerpo llega como Buffer y se reenvía byte a byte. */
export const GATEWAY_RAW_ROUTES = ['/apim'];

const HOP_BY_HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length']);
const BODY_PREVIEW = 64 * 1024;

function headerRecord(source: Record<string, string | string[] | undefined> | Headers): Record<string, string> {
  if (source instanceof Headers) return Object.fromEntries(source.entries());
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value)]));
}

function preview(buffer: Buffer, contentType?: string): string | undefined {
  if (buffer.length === 0) return undefined;
  const textual = !contentType || /json|xml|text|form|javascript|graphql|yaml/i.test(contentType);
  if (!textual) return `<${buffer.length} bytes of ${contentType}>`;
  const text = buffer.subarray(0, BODY_PREVIEW).toString('utf8');
  return buffer.length > BODY_PREVIEW ? `${text}\n… (${buffer.length - BODY_PREVIEW} more bytes)` : text;
}

/**
 * APIM local: /apim/{prefix}/{resto} -> {targetUrl}/{resto}. Aplica, en este orden, suscripción
 * (Ocp-Apim-Subscription-Key, o el header configurado en la API, o ?subscription-key), JWT (firma local, exp, aud y scopes/roles) y
 * transformación de headers; cada intercambio queda en el log de tráfico.
 */
@Controller('apim')
export class ApimController {
  constructor(
    private readonly state: GatewayStateService,
    private readonly entra: EntraService,
    private readonly log: GatewayLogService,
    private readonly hot: GatewayConfigService,
    private readonly telemetry: RequestTelemetryService,
  ) {}

  @All(['', '*path'])
  async proxy(@Req() req: Request, @Res() res: Response) {
    const started = performance.now();
    const startedAt = Date.now();
    const trace = this.telemetry.context(req.headers);
    const url = new URL(req.originalUrl, 'http://apim.local');
    const [, , prefix = '', ...rest] = url.pathname.split('/');
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const requestHeaders = headerRecord(req.headers);
    const correlationId = req.get('x-correlation-id') ?? req.get('x-ms-correlation-id') ?? randomUUID();
    const entry: TrafficEntry = {
      id: randomUUID(),
      at: new Date().toISOString(),
      method: req.method,
      path: req.originalUrl,
      policy: 'ok',
      policyDetail: '',
      status: 0,
      durationMs: 0,
      correlationId,
      requestHeaders,
      requestBody: preview(body, req.get('content-type')),
      requestBodySize: body.length,
    };

    const finish = (status: number, policy: PolicyOutcome, detail: string, payload?: unknown) => {
      entry.status = status;
      entry.policy = policy;
      entry.policyDetail = detail;
      entry.durationMs = Math.round(performance.now() - started);
      if (payload !== undefined) {
        const text = JSON.stringify(payload);
        entry.responseHeaders = { 'content-type': 'application/json' };
        entry.responseBody = text;
        entry.responseBodySize = Buffer.byteLength(text);
        res.status(status).setHeader('x-correlation-id', correlationId).json(payload);
      }
      this.log.addTraffic(entry);
      // The gateway's incoming request, in Telemetry, correlated with the caller and the backend.
      this.telemetry.track({
        roleName: entry.apiName ? `APIM · ${entry.apiName}` : 'APIM',
        source: 'apim',
        method: req.method,
        path: req.originalUrl,
        url: `${req.protocol}://${req.get('host') ?? 'localhost'}${req.originalUrl}`,
        status,
        startedAt,
        durationMs: entry.durationMs,
        headers: req.headers,
        trace,
        properties: { policy, ...(detail ? { policyDetail: detail } : {}), ...(entry.targetUrl ? { targetUrl: entry.targetUrl } : {}), 'x-correlation-id': correlationId },
      });
    };

    const api = this.state.apiByPrefix(prefix);
    if (!api) return finish(404, 'no-route', `No API is published at /apim/${prefix}`, { statusCode: 404, message: 'Resource not found' });
    entry.apiId = api.id;
    entry.apiName = api.name;

    // 1. Suscripción
    const keyHeader = api.subscriptionKeyHeader ?? 'ocp-apim-subscription-key';
    const keyValue = req.get(keyHeader) ?? url.searchParams.get('subscription-key') ?? undefined;
    if (api.requireSubscription) {
      if (!keyValue) {
        return finish(401, 'missing-key', `Missing ${keyHeader}`, {
          statusCode: 401,
          message: 'Access denied due to missing subscription key. Make sure to include subscription key when making requests to an API.',
        });
      }
      const key = this.state.keyByValue(keyValue);
      if (!key || !key.active) {
        return finish(401, 'invalid-key', key ? `Subscription ${key.name} is revoked` : 'Unknown subscription key', {
          statusCode: 401,
          message: 'Access denied due to invalid subscription key. Make sure to provide a valid key for an active subscription.',
        });
      }
      entry.consumer = key.name;
      this.state.touchKey(key.id);
    }

    // 2. JWT
    const consumers: string[] = entry.consumer ? [entry.consumer] : [];
    let appId: string | undefined;
    if (api.requireJwt) {
      const auth = req.get('authorization');
      if (!auth?.toLowerCase().startsWith('bearer ')) return finish(401, 'missing-jwt', 'Missing Authorization: Bearer token', { statusCode: 401, message: 'Unauthorized. Access token is missing or invalid.' });
      try {
        const claims = await this.entra.verify(auth.slice(7).trim(), api.requiredAudience);
        const granted = new Set([...(typeof claims.scp === 'string' ? claims.scp.split(' ') : []), ...(Array.isArray(claims.roles) ? (claims.roles as string[]) : [])]);
        const missing = api.requiredScopes.filter((scope) => !granted.has(scope));
        if (missing.length) return finish(403, 'forbidden', `Token lacks ${missing.join(', ')}`, { statusCode: 403, message: `Forbidden. Missing scope or role: ${missing.join(', ')}` });
        appId = typeof claims.appid === 'string' ? claims.appid : undefined;
        const app = appId ? this.state.appByClientId(appId) : undefined;
        if (app?.name ?? appId) consumers.push((app?.name ?? appId)!);
        entry.consumer = consumers.join(' · ');
      } catch (error) {
        return finish(401, 'invalid-jwt', (error as Error).message, { statusCode: 401, message: 'Unauthorized. Access token is missing or invalid.' });
      }
    }

    // 3. Transformación y reenvío
    const forwarded: Record<string, string> = {};
    for (const [key, value] of Object.entries(requestHeaders)) {
      const name = key.toLowerCase();
      if (HOP_BY_HOP.has(name) || name === keyHeader || api.removeHeaders.includes(name)) continue;
      forwarded[name] = value;
    }
    forwarded['x-forwarded-for'] = [req.get('x-forwarded-for'), req.socket.remoteAddress].filter(Boolean).join(', ');
    forwarded['x-forwarded-host'] = req.get('host') ?? '';
    forwarded['x-forwarded-proto'] = req.protocol;
    forwarded['x-correlation-id'] = correlationId;
    // W3C trace context: the backend continues this gateway request's operation, as behind Azure APIM.
    forwarded.traceparent = trace.traceparent;
    // Valores de header en ASCII: Kestrel, Tomcat y otros rechazan bytes fuera de rango.
    if (consumers.length) forwarded['x-consumer-app'] = consumers.join(', ').replace(/[^ -~]/g, '?');
    for (const [key, value] of Object.entries(api.injectHeaders)) forwarded[key.toLowerCase()] = value;
    url.searchParams.delete('subscription-key');
    const target = `${api.targetUrl}/${rest.join('/')}${url.search}`;
    entry.targetUrl = target;
    entry.forwardedHeaders = forwarded;

    try {
      const upstream = await fetch(target, {
        method: req.method,
        headers: forwarded,
        body: ['GET', 'HEAD'].includes(req.method) || body.length === 0 ? undefined : new Uint8Array(body),
        redirect: 'manual',
        signal: AbortSignal.timeout(this.hot.config.proxyTimeoutMs),
      });
      const responseBody = Buffer.from(await upstream.arrayBuffer());
      const responseHeaders = headerRecord(upstream.headers);
      // fetch ya descomprimió: no se reenvían content-encoding ni la longitud original.
      delete responseHeaders['content-encoding'];
      delete responseHeaders['content-length'];
      delete responseHeaders['transfer-encoding'];
      delete responseHeaders['connection'];
      entry.responseHeaders = responseHeaders;
      entry.responseBody = preview(responseBody, upstream.headers.get('content-type') ?? undefined);
      entry.responseBodySize = responseBody.length;
      res.status(upstream.status);
      for (const [key, value] of Object.entries(responseHeaders)) res.setHeader(key, value);
      res.setHeader('x-correlation-id', correlationId);
      res.end(responseBody);
      finish(upstream.status, 'ok', api.requireSubscription || api.requireJwt ? 'Policies passed' : 'No policies');
    } catch (error) {
      const timedOut = (error as Error).name === 'TimeoutError';
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      const detail = timedOut ? `Backend did not answer in ${this.hot.config.proxyTimeoutMs} ms` : cause === 'ECONNREFUSED' ? `Nothing is listening on ${api.targetUrl}` : (error as Error).message;
      finish(timedOut ? 504 : 502, 'backend-error', detail, { statusCode: timedOut ? 504 : 502, message: detail });
    }
  }
}
