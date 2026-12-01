import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { AccountSASPermissions, AccountSASResourceTypes, AccountSASServices, StorageSharedKeyCredential, generateAccountSASQueryParameters } from '@azure/storage-blob';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import { randomUUID } from 'node:crypto';
import { ensureLocalTls, RealtimeService } from '@buswatch/shared-backend';
import { StorageConfigService, type StorageConfig } from './storage.config.js';

export type ProxyService = 'blob' | 'queue';
type Action = 'read' | 'write' | 'delete' | 'send' | 'process' | 'manage';

interface Grant {
  principalClientId: string;
  role: string;
  service: ProxyService;
  resource: string;
  actions: Action[];
}

export interface ProxyLogEntry {
  id: string;
  at: string;
  service: ProxyService;
  method: string;
  path: string;
  principal?: string;
  resource: string;
  action: Action;
  /** allowed: forwarded to Azurite · denied: 401/403 from the proxy. */
  decision: 'allowed' | 'denied';
  status: number;
  reason?: string;
  role?: string;
  durationMs: number;
}

const STORAGE_AUDIENCES = new Set(['https://storage.azure.com', 'https://storage.azure.com/']);
const LOG_LIMIT = 300;
const GRANTS_TTL_MS = 2000;

/**
 * HTTPS RBAC proxy in front of Azurite (Blob and Queue). Like Azure with Entra auth, every request must
 * carry a bearer token from the local tenant (managed identity via /msi/token, or an app registration),
 * and the token's appid needs a role assignment that grants the operation on the container / queue or
 * the whole account. Allowed requests go to Azurite signed with an account SAS.
 */
@Injectable()
export class RbacProxyService implements OnModuleDestroy {
  private readonly logger = new Logger(RbacProxyService.name);
  private servers: Partial<Record<ProxyService, Server>> = {};
  private errors: Partial<Record<ProxyService, string>> = {};
  private grantsCache?: { at: number; tenantId: string; grants: Grant[] };
  private jwks?: { url: string; set: ReturnType<typeof createRemoteJWKSet> };
  private sas?: { query: string; renewAt: number };
  private log: ProxyLogEntry[] = [];

  constructor(
    private readonly hot: StorageConfigService,
    private readonly realtime: RealtimeService,
  ) {
    hot.onChange((next, previous) => this.apply(next, previous));
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  // ---------------------------------------------------------------- lifecycle

  private async apply(next: StorageConfig, previous?: StorageConfig): Promise<void> {
    this.sas = undefined;
    this.grantsCache = undefined;
    const same =
      previous &&
      previous.rbacProxyEnabled === next.rbacProxyEnabled &&
      previous.rbacProxyBlobPort === next.rbacProxyBlobPort &&
      previous.rbacProxyQueuePort === next.rbacProxyQueuePort &&
      Object.keys(this.servers).length > 0;
    if (same) return;
    await this.stop();
    if (!next.rbacProxyEnabled) return;
    const tls = await ensureLocalTls();
    const ports: Record<ProxyService, number> = { blob: next.rbacProxyBlobPort, queue: next.rbacProxyQueuePort };
    for (const service of ['blob', 'queue'] as const) {
      const server = createServer({ cert: tls.certPem, key: tls.keyPem }, (req, res) => void this.handle(service, req, res));
      // A busy port must not take the backend down: the status shows the error instead.
      await new Promise<void>((resolve) => {
        server.once('error', (error: NodeJS.ErrnoException) => {
          this.errors[service] = error.code === 'EADDRINUSE' ? `Port ${ports[service]} is already in use` : error.message;
          this.logger.warn(`RBAC proxy (${service}) could not listen: ${this.errors[service]}`);
          resolve();
        });
        server.listen(ports[service], () => {
          this.servers[service] = server;
          delete this.errors[service];
          this.logger.log(`RBAC proxy (${service}) on https://localhost:${ports[service]}/${this.account().name}`);
          resolve();
        });
      });
    }
  }

  private async stop(): Promise<void> {
    const servers = Object.values(this.servers);
    this.servers = {};
    this.errors = {};
    await Promise.all(servers.map((server) => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    })));
  }

  status() {
    const config = this.hot.config;
    const account = this.account().name;
    const describe = (service: ProxyService, port: number) => ({
      listening: Boolean(this.servers[service]),
      error: this.errors[service],
      url: `https://localhost:${port}/${account}`,
    });
    return {
      enabled: config.rbacProxyEnabled,
      blob: describe('blob', config.rbacProxyBlobPort),
      queue: describe('queue', config.rbacProxyQueuePort),
      identityUrl: config.identityUrl,
      log: this.log,
    };
  }

  clearLog(): void {
    this.log = [];
  }

  // ---------------------------------------------------------------- request path

  private async handle(service: ProxyService, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const started = Date.now();
    const url = new URL(req.url ?? '/', 'https://proxy');
    const method = (req.method ?? 'GET').toUpperCase();
    const target = this.classify(service, method, url);
    const entry = (decision: ProxyLogEntry['decision'], status: number, extra: Partial<ProxyLogEntry> = {}) =>
      this.record({ id: randomUUID(), at: new Date().toISOString(), service, method, path: url.pathname, resource: target.resource, action: target.action, decision, status, durationMs: Date.now() - started, ...extra });

    if (method === 'OPTIONS') return this.forward(service, req, res, url, () => entry('allowed', res.statusCode));

    const header = req.headers.authorization ?? '';
    if (!/^Bearer\s+/i.test(header)) {
      const reason = header ? 'Only bearer tokens are accepted: use ManagedIdentityCredential or another Entra credential' : 'No Authorization header';
      this.deny(res, 401, header ? 'InvalidAuthenticationInfo' : 'NoAuthenticationInformation', reason, true);
      return void entry('denied', 401, { reason });
    }

    let payload: JWTPayload;
    let grants: Grant[];
    try {
      ({ grants } = await this.grants());
      payload = await this.verify(header.replace(/^Bearer\s+/i, '').trim());
    } catch (error) {
      const reason = `Token rejected: ${(error as Error).message}`;
      this.deny(res, 401, 'InvalidAuthenticationInfo', reason, true);
      return void entry('denied', 401, { reason });
    }

    const principal = String(payload.appid ?? payload.azp ?? '');
    const match = grants.find(
      (grant) => grant.principalClientId === principal && grant.service === service && (grant.resource === '*' || grant.resource === target.resource) && grant.actions.includes(target.action),
    );
    if (!match) {
      const scope = target.resource === '*' ? 'the account' : `${service === 'blob' ? 'container' : 'queue'} ${target.resource}`;
      const reason = `${principal || 'The token'} has no role that grants ${target.action} on ${scope}`;
      this.deny(res, 403, 'AuthorizationPermissionMismatch', `This request is not authorized to perform this operation using this permission. ${reason}.`);
      return void entry('denied', 403, { principal, reason });
    }

    this.forward(service, req, res, url, () => {
      entry('allowed', res.statusCode, { principal, role: match.role });
      if (service === 'blob' && target.resource !== '*' && res.statusCode < 300 && ['write', 'delete'].includes(target.action)) this.announce(method, url);
    });
  }

  /** Maps a REST call to the resource (container / queue, '*' = account) and the action a role must grant. */
  private classify(service: ProxyService, method: string, url: URL): { resource: string; action: Action } {
    const [, , first, ...rest] = url.pathname.split('/').map(decodeURIComponent);
    const resource = first || '*';
    const comp = url.searchParams.get('comp');
    const read = method === 'GET' || method === 'HEAD';
    if (service === 'blob') {
      if (resource === '*') return { resource, action: read || comp === 'userdelegationkey' ? 'read' : 'manage' };
      if (read) return { resource, action: 'read' };
      if (comp === 'acl' && rest.length === 0) return { resource, action: 'manage' };
      return { resource, action: method === 'DELETE' ? 'delete' : 'write' };
    }
    // Queue: /<account>/<queue>[/messages[/<id>]]
    if (resource === '*') return { resource, action: read ? 'read' : 'manage' };
    if (rest[0] !== 'messages') return { resource, action: read ? 'read' : 'manage' };
    if (rest.length === 1) {
      if (method === 'POST') return { resource, action: 'send' };
      if (read) return { resource, action: url.searchParams.get('peekonly') === 'true' ? 'read' : 'process' };
      return { resource, action: 'manage' };
    }
    return { resource, action: method === 'DELETE' ? 'process' : 'write' };
  }

  private forward(service: ProxyService, req: IncomingMessage, res: ServerResponse, url: URL, done: () => void): void {
    const { endpoints, credential } = this.account();
    const upstream = new URL(endpoints[service]);
    const query = new URLSearchParams(url.search);
    for (const [key, value] of new URLSearchParams(this.accountSas(credential))) query.set(key, value);
    const headers = { ...req.headers, host: upstream.host };
    delete headers.authorization;
    const outgoing = httpRequest(
      { protocol: upstream.protocol, hostname: upstream.hostname, port: upstream.port, method: req.method, path: `${url.pathname}?${query.toString()}`, headers },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.statusMessage, response.headers);
        response.pipe(res);
        response.on('end', done);
      },
    );
    outgoing.on('error', (error) => {
      if (!res.headersSent) this.deny(res, 502, 'ServerBusy', `Azurite is not reachable at ${upstream.origin}: ${error.message}`);
      else res.destroy();
      done();
    });
    req.pipe(outgoing);
  }

  private deny(res: ServerResponse, status: number, code: string, message: string, challenge = false): void {
    if (res.headersSent) return;
    const requestId = randomUUID();
    const headers: Record<string, string> = { 'content-type': 'application/xml', 'x-ms-request-id': requestId, 'x-ms-error-code': code };
    if (challenge) {
      const tenant = this.grantsCache?.tenantId ?? 'buswatch-local';
      headers['www-authenticate'] = `Bearer authorization_uri=${this.hot.config.identityUrl.replace(/\/+$/, '')}/entra/${tenant}/oauth2/authorize resource_id=https://storage.azure.com`;
    }
    res.writeHead(status, headers);
    res.end(`<?xml version="1.0" encoding="utf-8"?><Error><Code>${code}</Code><Message>${escapeXml(message)}\nRequestId:${requestId}\nTime:${new Date().toISOString()}</Message></Error>`);
  }

  // ---------------------------------------------------------------- identity

  private async grants(): Promise<{ tenantId: string; grants: Grant[] }> {
    if (this.grantsCache && Date.now() - this.grantsCache.at < GRANTS_TTL_MS) return this.grantsCache;
    const base = this.hot.config.identityUrl.replace(/\/+$/, '');
    const response = await fetch(`${base}/api/gateway/rbac/grants`, { signal: AbortSignal.timeout(3000) }).catch((error: unknown) => {
      throw new Error(`Identity & Gateway is not reachable at ${base} (${(error as Error).message})`);
    });
    if (!response.ok) throw new Error(`Identity & Gateway answered ${response.status} for the role assignments`);
    const body = (await response.json()) as { tenantId: string; grants: Grant[] };
    this.grantsCache = { at: Date.now(), ...body };
    return this.grantsCache;
  }

  private async verify(token: string): Promise<JWTPayload> {
    const tenant = this.grantsCache?.tenantId ?? 'buswatch-local';
    const url = `${this.hot.config.identityUrl.replace(/\/+$/, '')}/entra/${tenant}/discovery/v2.0/keys`;
    if (this.jwks?.url !== url) this.jwks = { url, set: createRemoteJWKSet(new URL(url), { timeoutDuration: 3000, cooldownDuration: 5000 }) };
    const { payload } = await jwtVerify(token, this.jwks.set, { algorithms: ['RS256'], clockTolerance: 5 });
    if (typeof payload.iss !== 'string' || !payload.iss.endsWith(`/entra/${tenant}/v2.0`)) throw new Error(`issuer ${String(payload.iss)} is not the local tenant ${tenant}`);
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.some((aud) => aud && STORAGE_AUDIENCES.has(aud))) {
      throw new Error(`audience ${audiences.join(', ')} is not https://storage.azure.com (request the scope https://storage.azure.com/.default)`);
    }
    return payload;
  }

  // ---------------------------------------------------------------- Azurite account

  private account() {
    const parts = Object.fromEntries(
      this.hot.config.connectionString
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
          const index = part.indexOf('=');
          return [part.slice(0, index).toLowerCase(), part.slice(index + 1)];
        }),
    );
    const name = parts.accountname ?? 'devstoreaccount1';
    const key = parts.accountkey ?? 'Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==';
    const blob = (parts.blobendpoint ?? `http://127.0.0.1:10000/${name}`).replace(/\/+$/, '');
    const queue = (parts.queueendpoint ?? blob.replace(/:10000(?=\/|$)/, ':10001')).replace(/\/+$/, '');
    return { name, credential: new StorageSharedKeyCredential(name, key), endpoints: { blob: new URL(blob).origin, queue: new URL(queue).origin } as Record<ProxyService, string> };
  }

  /** Account SAS (blob + queue, every permission) the proxy appends after authorizing; renewed hourly. */
  private accountSas(credential: StorageSharedKeyCredential): string {
    if (this.sas && Date.now() < this.sas.renewAt) return this.sas.query;
    const expiresOn = new Date(Date.now() + 24 * 3_600_000);
    const query = generateAccountSASQueryParameters(
      {
        services: AccountSASServices.parse('bq').toString(),
        resourceTypes: AccountSASResourceTypes.parse('sco').toString(),
        permissions: AccountSASPermissions.parse('rwdlacuptfxi'),
        startsOn: new Date(Date.now() - 5 * 60_000),
        expiresOn,
      },
      credential,
    ).toString();
    this.sas = { query, renewAt: Date.now() + 3_600_000 };
    return query;
  }

  // ---------------------------------------------------------------- realtime

  private record(entry: ProxyLogEntry): void {
    this.log = [entry, ...this.log].slice(0, LOG_LIMIT);
    this.realtime.emit('storage', 'storage:proxy', entry);
  }

  /** Writes through the proxy refresh the Storage explorer like the ones made from the UI. */
  private announce(method: string, url: URL): void {
    const [, , container, ...blob] = url.pathname.split('/').map(decodeURIComponent);
    if (!container) return;
    const name = blob.join('/');
    if (!name) {
      const action = method === 'DELETE' ? 'container-deleted' : url.searchParams.get('restype') === 'container' && method === 'PUT' && !url.searchParams.get('comp') ? 'container-created' : 'metadata';
      this.realtime.emit('storage', 'storage:changed', { container, action, names: [] });
      return;
    }
    this.realtime.emit('storage', 'storage:changed', { container, action: method === 'DELETE' ? 'deleted' : 'uploaded', names: [name] });
  }
}

function escapeXml(value: string): string {
  return value.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);
}
