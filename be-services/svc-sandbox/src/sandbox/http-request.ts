import { existsSync, readFileSync } from 'node:fs';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { rootCertificates } from 'node:tls';
import { localCaPath } from '@buswatch/shared-backend';
import type { HttpRequestDto, KeyValueDto, LegacyWebhook } from './sandbox.dto.js';
import { EMPTY_CONTEXT, renderTemplate, type TemplateContext } from './matching.js';

export interface HttpRequestDef extends HttpRequestDto {
  id: string;
  createdAt: string;
}

export interface Environment {
  id: string;
  name: string;
  variables: KeyValueDto[];
}

/** The request as it goes on the wire, after variables, auth and body mode. */
export interface PreparedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
  /** {{expressions}} nothing resolved: sent literally. */
  unresolved: string[];
}

export interface HttpResult {
  status: number;
  statusText?: string;
  httpVersion?: string;
  headers: Record<string, string>;
  body: Buffer;
  /** Body larger than the cap: truncated. */
  truncated: boolean;
  timings: { totalMs: number; firstByteMs?: number };
  /** Redirects followed, in order (Location of each hop). */
  redirects: string[];
  remoteAddress?: string;
}

const MAX_BODY = 5 * 1024 * 1024;
const MAX_REDIRECTS = 10;
const BODY_TYPES: Record<string, string> = { json: 'application/json', text: 'text/plain; charset=utf-8', xml: 'application/xml', urlencoded: 'application/x-www-form-urlencoded' };

export function emptyRequest(integrationId: string, name = 'New request'): HttpRequestDto {
  return {
    integrationId,
    name,
    method: 'GET',
    url: 'http://localhost:8080/',
    params: [],
    headers: [],
    auth: { type: 'none' },
    body: { mode: 'none', raw: '', form: [] },
    settings: { followRedirects: true, verifyTls: true },
  };
}

/** Outbound webhooks stored before requests replaced them. */
export function migrateWebhook(webhook: LegacyWebhook): HttpRequestDef {
  const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(webhook.method) ? (webhook.method as HttpRequestDto['method']) : 'POST';
  const raw = webhook.body ?? '';
  return {
    id: webhook.id,
    createdAt: webhook.createdAt,
    integrationId: webhook.integrationId,
    name: webhook.name,
    method,
    url: webhook.url,
    params: [],
    headers: Object.entries(webhook.headers ?? {}).map(([key, value]) => ({ key, value, enabled: true })),
    auth: { type: 'none' },
    body: { mode: !raw.trim() || method === 'GET' ? 'none' : /^\s*[[{]/.test(raw) ? 'json' : 'text', raw, form: [] },
    settings: { followRedirects: true, verifyTls: true },
  };
}

export function environmentVars(environment?: Environment): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const variable of environment?.variables ?? []) if (variable.enabled && variable.key.trim()) vars[variable.key.trim()] = variable.value;
  return vars;
}

const hasHeader = (headers: Record<string, string>, name: string) => Object.keys(headers).some((key) => key.toLowerCase() === name.toLowerCase());

/**
 * Renders a saved/draft request: {{variables}} of the environment, {{request.*}} of the context (a mocked
 * request, for callbacks), dynamic values ({{uuid}}, {{now+5m}}…), then auth and the body mode.
 */
export function prepareRequest(def: HttpRequestDto, vars: Record<string, string>, context: TemplateContext = EMPTY_CONTEXT): PreparedRequest {
  const unresolved = new Set<string>();
  const render = (value: string) => renderTemplate(value, context, { vars, unresolved });
  let url = render(def.url.trim());
  const headers: Record<string, string> = {};
  for (const row of def.headers) if (row.enabled && row.key.trim()) headers[render(row.key.trim())] = render(row.value);

  const auth = def.auth;
  if (auth.type === 'bearer' && auth.token?.trim()) headers.Authorization = `Bearer ${render(auth.token.trim())}`;
  if (auth.type === 'basic' && (auth.username || auth.password)) headers.Authorization = `Basic ${Buffer.from(`${render(auth.username ?? '')}:${render(auth.password ?? '')}`).toString('base64')}`;
  if (auth.type === 'apikey' && auth.key?.trim()) {
    const key = render(auth.key.trim());
    const value = render(auth.value ?? '');
    if (auth.addTo === 'query') url += `${url.includes('?') ? '&' : '?'}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
    else headers[key] = value;
  }

  let body: string | undefined;
  const mode = def.body.mode;
  if (mode !== 'none' && def.method !== 'GET' && def.method !== 'HEAD') {
    body =
      mode === 'urlencoded'
        ? new URLSearchParams(def.body.form.filter((row) => row.enabled && row.key.trim()).map((row) => [render(row.key.trim()), render(row.value)])).toString()
        : render(def.body.raw);
    if (!hasHeader(headers, 'content-type')) headers['Content-Type'] = BODY_TYPES[mode];
  }
  return { method: def.method, url, headers, body, unresolved: [...unresolved] };
}

let trusted: string[] | undefined;
/** System CAs plus the Buswatch local CA, so the local APIM/Key Vault/Storage HTTPS endpoints validate. */
function trustedCas(): string[] {
  if (!trusted) {
    trusted = [...rootCertificates];
    try {
      const path = localCaPath();
      if (existsSync(path)) trusted.push(readFileSync(path, 'utf8'));
    } catch {
      // No local CA yet: system CAs only.
    }
  }
  return trusted;
}

function flatHeaders(headers: IncomingHttpHeaders): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).filter(([, value]) => value !== undefined).map(([key, value]) => [key, Array.isArray(value) ? value.join(', ') : String(value)]));
}

/** One HTTP exchange with node:http(s): status, headers, body (capped), timings and redirects. */
export async function executeRequest(prepared: PreparedRequest, options: { timeoutMs: number; followRedirects: boolean; verifyTls: boolean }): Promise<HttpResult> {
  const started = performance.now();
  const redirects: string[] = [];
  let target = new URL(prepared.url);
  let method = prepared.method;
  let body = prepared.body;
  let headers = { ...prepared.headers };
  const deadline = Date.now() + options.timeoutMs;

  for (;;) {
    const result = await once(target, method, headers, body, options.verifyTls, Math.max(1, deadline - Date.now()), started);
    const location = result.headers.location;
    if (options.followRedirects && location && [301, 302, 303, 307, 308].includes(result.status) && redirects.length < MAX_REDIRECTS) {
      target = new URL(location, target);
      redirects.push(target.toString());
      if (result.status === 303 || ((result.status === 301 || result.status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
        headers = Object.fromEntries(Object.entries(headers).filter(([key]) => !['content-type', 'content-length'].includes(key.toLowerCase())));
      }
      continue;
    }
    return { ...result, redirects, timings: { ...result.timings, totalMs: Math.round(performance.now() - started) } };
  }
}

function once(url: URL, method: string, headers: Record<string, string>, body: string | undefined, verifyTls: boolean, timeoutMs: number, started: number): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const https = url.protocol === 'https:';
    const payload = body === undefined ? undefined : Buffer.from(body, 'utf8');
    const outgoing = { ...headers };
    if (payload && !hasHeader(outgoing, 'content-length')) outgoing['Content-Length'] = String(payload.length);
    if (!hasHeader(outgoing, 'user-agent')) outgoing['User-Agent'] = 'Buswatch-Sandbox/1.0';
    if (!hasHeader(outgoing, 'accept')) outgoing.Accept = '*/*';
    const send = https ? httpsRequest : httpRequest;
    const req = send(
      url,
      { method, headers: outgoing, ...(https ? { rejectUnauthorized: verifyTls, ca: verifyTls ? trustedCas() : undefined } : {}) },
      (res) => {
        const firstByteMs = Math.round(performance.now() - started);
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        res.on('data', (chunk: Buffer) => {
          if (size >= MAX_BODY) {
            truncated = true;
            return;
          }
          chunks.push(chunk.subarray(0, MAX_BODY - size));
          size += chunk.length;
          if (size > MAX_BODY) truncated = true;
        });
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            statusText: res.statusMessage,
            httpVersion: res.httpVersion,
            headers: flatHeaders(res.headers),
            body: Buffer.concat(chunks),
            truncated,
            timings: { totalMs: 0, firstByteMs },
            redirects: [],
            remoteAddress: req.socket?.remoteAddress ? `${req.socket.remoteAddress}:${req.socket.remotePort}` : undefined,
          }),
        );
        res.on('error', reject);
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(Object.assign(new Error(`No answer in ${timeoutMs} ms`), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** Readable cause for a failed exchange. */
export function describeError(error: unknown, url: string): string {
  const code = (error as { code?: string }).code;
  const host = (() => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  })();
  if (code === 'ECONNREFUSED') return `Nothing is listening on ${host} (ECONNREFUSED)`;
  if (code === 'ENOTFOUND') return `Host ${host} not found (ENOTFOUND)`;
  if (code === 'ETIMEDOUT') return (error as Error).message;
  if (code === 'ECONNRESET') return 'The connection was reset by the server (ECONNRESET)';
  if (code && /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) return `TLS: ${(error as Error).message} (${code}). Turn off "Verify TLS" to skip the check.`;
  return `${(error as Error).message}${code ? ` (${code})` : ''}`;
}

/** curl command equivalent to the prepared request (as sent). */
export function toCurl(prepared: PreparedRequest, verifyTls: boolean): string {
  const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;
  const parts = [`curl -X ${prepared.method} ${quote(prepared.url)}`];
  for (const [key, value] of Object.entries(prepared.headers)) parts.push(`-H ${quote(`${key}: ${value}`)}`);
  if (prepared.body !== undefined) parts.push(`--data-raw ${quote(prepared.body)}`);
  if (!verifyTls) parts.push('-k');
  return parts.join(' \\\n  ');
}
