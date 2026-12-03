import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import { randomUUID } from 'node:crypto';
import { ensureLocalTls } from '@buswatch/shared-backend';
import { VaultConfigService, type VaultConfig } from './vault.config.js';
import { DEFAULT_LABEL, VaultStoreService, type VaultItem } from './vault-store.service.js';

interface Grant {
  principalClientId: string;
  role: string;
  service: string;
  resource: string;
  actions: string[];
}

const GRANTS_TTL_MS = 2000;

/**
 * Azure Key Vault data plane over HTTPS (secrets, read side), so the Key Vault SDK with
 * ManagedIdentityCredential works unchanged against Buswatch Key Vault:
 *   1. the SDK calls without a token and gets 401 + WWW-Authenticate with authorization and resource;
 *   2. it asks the managed identity endpoint (/msi/token) for a token with that resource and retries;
 *   3. the token must come from the local tenant and its appid needs Key Vault Secrets User/Officer
 *      on the secret or on '*' (role assignments in Identity & Gateway).
 * The vault URL must be a subdomain (https://vault.localtest.me:<port>/, which resolves to 127.0.0.1): the
 * SDKs only accept a challenge resource that is a parent domain of the vault host.
 */
@Injectable()
export class KeyVaultHttpsService implements OnModuleDestroy {
  private readonly logger = new Logger(KeyVaultHttpsService.name);
  private server?: Server;
  private error?: string;
  private grantsCache?: { at: number; tenantId: string; grants: Grant[] };
  private jwks?: { url: string; set: ReturnType<typeof createRemoteJWKSet> };

  constructor(
    private readonly hot: VaultConfigService,
    private readonly vault: VaultStoreService,
  ) {
    hot.onChange((next, previous) => this.apply(next, previous));
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  status() {
    const config = this.hot.config;
    return { enabled: config.keyVaultHttpsEnabled, listening: Boolean(this.server), error: this.error, url: `https://vault.localtest.me:${config.keyVaultHttpsPort}/` };
  }

  private async apply(next: VaultConfig, previous?: VaultConfig): Promise<void> {
    if (previous && this.server && previous.keyVaultHttpsEnabled === next.keyVaultHttpsEnabled && previous.keyVaultHttpsPort === next.keyVaultHttpsPort) return;
    await this.stop();
    if (!next.keyVaultHttpsEnabled) return;
    const tls = await ensureLocalTls();
    const server = createServer({ cert: tls.certPem, key: tls.keyPem }, (req, res) => void this.handle(req, res));
    await new Promise<void>((done) => {
      server.once('error', (error: NodeJS.ErrnoException) => {
        this.error = error.code === 'EADDRINUSE' ? `Port ${next.keyVaultHttpsPort} is already in use` : error.message;
        this.logger.warn(`Key Vault HTTPS endpoint could not listen: ${this.error}`);
        done();
      });
      server.listen(next.keyVaultHttpsPort, () => {
        this.server = server;
        this.error = undefined;
        this.logger.log(`Key Vault (HTTPS, Entra auth) on https://vault.localtest.me:${next.keyVaultHttpsPort}/`);
        done();
      });
    });
  }

  private async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (!server) return;
    await new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  }

  // ---------------------------------------------------------------- requests

  private send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'x-ms-request-id': randomUUID(), ...headers });
    res.end(JSON.stringify(body));
  }

  private fail(res: ServerResponse, status: number, code: string, message: string, headers: Record<string, string> = {}): void {
    this.send(res, status, { error: { code, message } }, headers);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', `https://${req.headers.host ?? 'localhost'}`);
    // The SDKs require the vault host to be a subdomain of the challenge resource (host.endsWith("." + resource)),
    // as vault.azure.net is for <name>.vault.azure.net: vault.localtest.me → https://localtest.me.
    const labels = url.hostname.split('.');
    const resource = `https://${labels.length > 2 ? labels.slice(1).join('.') : url.hostname}`;
    const tenant = this.grantsCache?.tenantId ?? 'buswatch-local';
    const challenge = { 'www-authenticate': `Bearer authorization="${this.hot.config.identityUrl.replace(/\/+$/, '')}/entra/${tenant}", resource="${resource}"` };
    const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (segments[0] !== 'secrets') return this.fail(res, 404, 'NotFound', `${url.pathname} is not served by the local Key Vault (only /secrets)`);
    if (req.method !== 'GET') return this.fail(res, 405, 'MethodNotAllowed', 'The local Key Vault endpoint only reads secrets: manage them in the Key Vault module');

    const header = req.headers.authorization ?? '';
    if (!/^Bearer\s+/i.test(header)) return this.fail(res, 401, 'Unauthorized', 'AKV10000: Request is missing a Bearer or PoP token.', challenge);

    let payload: JWTPayload;
    let grants: Grant[];
    try {
      ({ grants } = await this.grants());
      payload = await this.verify(header.replace(/^Bearer\s+/i, '').trim(), resource);
    } catch (error) {
      this.logger.warn(`Key Vault: token rejected (${(error as Error).message})`);
      return this.fail(res, 401, 'Unauthorized', `AKV10022: Invalid audience or token: ${(error as Error).message}`, challenge);
    }

    const principal = String(payload.appid ?? payload.azp ?? '');
    const name = segments[1];
    const allowed = (secret: string) => grants.some((grant) => grant.principalClientId === principal && grant.service === 'keyvault' && (grant.resource === '*' || grant.resource === secret) && grant.actions.includes('read'));

    if (!name) {
      // List: only the secrets the principal may read, without values (as Key Vault lists).
      const items = this.vault.resolve(DEFAULT_LABEL, 'secret').filter((item) => allowed(item.key));
      return this.send(res, 200, { value: items.map((item) => ({ id: `${url.origin}/secrets/${item.key}`, attributes: this.attributes(item), tags: {} })), nextLink: null });
    }
    if (!allowed(name)) {
      this.logger.warn(`Key Vault: ${principal} has no role to read ${name}`);
      return this.fail(res, 403, 'Forbidden', `Caller is not authorized to perform action on resource. Caller: appid=${principal}; Action: 'Microsoft.KeyVault/vaults/secrets/getSecret/action'; Resource: '${name}'. Assign Key Vault Secrets User in Identity & Gateway.`);
    }
    const version = segments[2];
    const item = this.vault.lookup('secret', name, DEFAULT_LABEL);
    if (!item || (version && version !== String(item.version))) return this.fail(res, 404, 'SecretNotFound', `A secret with (name/id) ${name}${version ? `/${version}` : ''} was not found in this key vault.`);
    if (!item.enabled) return this.fail(res, 403, 'Forbidden', 'Operation get is not allowed on a disabled secret.');
    this.logger.log(`Key Vault: ${principal} read ${name}`);
    this.send(res, 200, { value: item.value ?? '', id: `${url.origin}/secrets/${item.key}/${item.version}`, ...(item.contentType ? { contentType: item.contentType } : {}), attributes: this.attributes(item), tags: {} });
  }

  private attributes(item: VaultItem) {
    return { enabled: item.enabled, created: Math.floor(Date.parse(item.createdAt) / 1000), updated: Math.floor(Date.parse(item.updatedAt) / 1000), recoveryLevel: 'Purgeable' };
  }

  // ---------------------------------------------------------------- identity

  private async grants(): Promise<{ tenantId: string; grants: Grant[] }> {
    if (this.grantsCache && Date.now() - this.grantsCache.at < GRANTS_TTL_MS) return this.grantsCache;
    const base = this.hot.config.identityUrl.replace(/\/+$/, '');
    const response = await fetch(`${base}/api/gateway/rbac/grants`, { signal: AbortSignal.timeout(3000) }).catch((error: unknown) => {
      throw new Error(`Identity & Gateway is not reachable at ${base} (${(error as Error).message})`);
    });
    if (!response.ok) throw new Error(`Identity & Gateway answered ${response.status} for the role assignments`);
    this.grantsCache = { at: Date.now(), ...((await response.json()) as { tenantId: string; grants: Grant[] }) };
    return this.grantsCache;
  }

  private async verify(token: string, resource: string): Promise<JWTPayload> {
    const tenant = this.grantsCache?.tenantId ?? 'buswatch-local';
    const url = `${this.hot.config.identityUrl.replace(/\/+$/, '')}/entra/${tenant}/discovery/v2.0/keys`;
    if (this.jwks?.url !== url) this.jwks = { url, set: createRemoteJWKSet(new URL(url), { timeoutDuration: 3000, cooldownDuration: 5000 }) };
    const { payload } = await jwtVerify(token, this.jwks.set, { algorithms: ['RS256'], clockTolerance: 5 });
    if (typeof payload.iss !== 'string' || !payload.iss.endsWith(`/entra/${tenant}/v2.0`)) throw new Error(`issuer ${String(payload.iss)} is not the local tenant`);
    const audiences = (Array.isArray(payload.aud) ? payload.aud : [payload.aud]).map((aud) => String(aud).replace(/\/+$/, ''));
    if (!audiences.includes(resource) && !audiences.includes('https://vault.azure.net')) throw new Error(`audience ${audiences.join(', ')} is not ${resource}`);
    return payload;
  }
}
