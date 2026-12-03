import { BadRequestException, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  SignJWT,
  calculateJwkThumbprint,
  decodeJwt,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  importJWK,
  jwtVerify,
  type JWK,
  type JWTPayload,
  type KeyLike,
} from 'jose';
import { ConfigStore } from '@buswatch/shared-backend';
import { GatewayConfigService } from './gateway.config.js';
import type { AppRegistration, ManagedIdentity } from './gateway-state.service.js';

/** .buswatch-data/gateway-keys.config.json: el par RSA sobrevive reinicios (los tokens emitidos siguen siendo válidos). */
const KEY_FILE = 'gateway-keys';
const RESERVED = new Set(['iss', 'iat', 'nbf', 'exp']);

export interface IssuedToken {
  token: string;
  expiresIn: number;
  expiresAt: string;
  audience: string;
  claims: JWTPayload;
}

export interface TokenInspection {
  header: Record<string, unknown> | null;
  payload: JWTPayload | null;
  /** valid: firmado por esta clave · invalid: firma o formato incorrecto · foreign: kid desconocido. */
  signature: 'valid' | 'invalid' | 'foreign';
  error?: string;
  issuedAt?: string;
  expiresAt?: string;
  expired?: boolean;
  issuerMatches?: boolean;
}

/** Emisor OIDC local: clave RS256 persistida, discovery, JWKS, emisión y verificación de JWT. */
@Injectable()
export class EntraService implements OnModuleInit {
  private readonly logger = new Logger(EntraService.name);
  private privateKey!: KeyLike;
  private publicKey!: KeyLike;
  private publicJwk!: JWK;
  kid!: string;

  constructor(
    private readonly store: ConfigStore,
    private readonly hot: GatewayConfigService,
  ) {}

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<{ privateJwk: JWK }>(KEY_FILE);
    let privateJwk = saved?.value.privateJwk;
    if (!privateJwk) {
      const pair = await generateKeyPair('RS256', { modulusLength: 2048, extractable: true });
      privateJwk = await exportJWK(pair.privateKey);
      await this.store.write(KEY_FILE, { privateJwk, createdAt: new Date().toISOString() });
      this.logger.log('Generated a new RSA-2048 signing key');
    }
    this.privateKey = (await importJWK(privateJwk, 'RS256')) as KeyLike;
    const { kty, n, e } = privateJwk;
    this.publicJwk = { kty, n, e };
    this.publicKey = (await importJWK(this.publicJwk, 'RS256')) as KeyLike;
    this.kid = await calculateJwkThumbprint(this.publicJwk);
    this.publicJwk = { ...this.publicJwk, kid: this.kid, use: 'sig', alg: 'RS256' };
  }

  /** Base de URLs: issuerBaseUrl de la config o la URL con la que llegó la petición. */
  base(requestBase: string): string {
    return (this.hot.config.issuerBaseUrl || requestBase).replace(/\/+$/, '');
  }

  issuer(base: string): string {
    return `${base}/entra/${this.hot.config.tenantId}/v2.0`;
  }

  endpoints(requestBase: string) {
    const base = this.base(requestBase);
    const tenant = this.hot.config.tenantId;
    return {
      tenantId: tenant,
      issuer: this.issuer(base),
      discovery: `${base}/entra/${tenant}/v2.0/.well-known/openid-configuration`,
      jwks: `${base}/entra/${tenant}/discovery/v2.0/keys`,
      token: `${base}/entra/${tenant}/oauth2/v2.0/token`,
      apim: `${base}/apim`,
      msi: `${base}/msi/token`,
    };
  }

  discovery(requestBase: string) {
    const endpoints = this.endpoints(requestBase);
    return {
      issuer: endpoints.issuer,
      token_endpoint: endpoints.token,
      jwks_uri: endpoints.jwks,
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      grant_types_supported: ['client_credentials'],
      response_types_supported: ['token'],
      subject_types_supported: ['pairwise'],
      id_token_signing_alg_values_supported: ['RS256'],
      claims_supported: ['aud', 'iss', 'iat', 'nbf', 'exp', 'tid', 'appid', 'azp', 'oid', 'sub', 'roles', 'scp', 'ver'],
      tenant_region_scope: 'LOCAL',
    };
  }

  jwks() {
    return { keys: [this.publicJwk] };
  }

  /** scope "api://x/.default" -> aud "api://x" (como Entra); sin scope, api://{clientId}. */
  audienceFromScope(scope: string | undefined, app: AppRegistration): string {
    const first = scope?.split(/\s+/).find(Boolean);
    if (!first) return `api://${app.clientId}`;
    return first.endsWith('/.default') ? first.slice(0, -'/.default'.length) : first;
  }

  async issue(app: AppRegistration, requestBase: string, options: { audience: string; customClaims?: Record<string, unknown>; delegated?: boolean }): Promise<IssuedToken> {
    const now = Math.floor(Date.now() / 1000);
    const expiresIn = app.ttlMinutes * 60;
    const claims: JWTPayload = {
      aud: options.audience,
      tid: this.hot.config.tenantId,
      appid: app.clientId,
      azp: app.clientId,
      oid: app.id,
      sub: app.id,
      ver: '2.0',
      uti: randomUUID(),
      ...(app.roles.length ? { roles: app.roles } : {}),
      ...(options.delegated && app.scopes.length ? { scp: app.scopes.join(' ') } : {}),
    };
    for (const [key, value] of Object.entries(options.customClaims ?? {})) {
      if (RESERVED.has(key)) throw new BadRequestException(`Claim ${key} is set by the issuer`);
      claims[key] = value;
    }
    const token = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: this.kid })
      .setIssuer(this.issuer(this.base(requestBase)))
      .setIssuedAt(now)
      .setNotBefore(now)
      .setExpirationTime(now + expiresIn)
      .sign(this.privateKey);
    return { token, expiresIn, expiresAt: new Date((now + expiresIn) * 1000).toISOString(), audience: options.audience, claims };
  }

  /** Managed identity token (App Service MSI protocol): aud = resource, appid = clientId, oid = principalId, 24 h. */
  issueForIdentity(identity: ManagedIdentity, requestBase: string, resource: string): Promise<IssuedToken> {
    const principal: AppRegistration = { id: identity.principalId, name: identity.name, clientId: identity.clientId, clientSecret: '', ttlMinutes: 1440, roles: [], scopes: [], createdAt: identity.createdAt };
    return this.issue(principal, requestBase, { audience: resource, customClaims: { idtyp: 'app', xms_mirid: `/subscriptions/local/resourcegroups/buswatch/providers/Microsoft.ManagedIdentity/userAssignedIdentities/${identity.name}` } });
  }

  /** Verificación para el APIM: firma con la clave local, exp/nbf, iss de este tenant y aud opcional. */
  async verify(token: string, audience?: string): Promise<JWTPayload> {
    const { payload } = await jwtVerify(token, this.publicKey, { algorithms: ['RS256'], audience: audience || undefined, clockTolerance: 5 });
    if (typeof payload.iss !== 'string' || !payload.iss.endsWith(`/entra/${this.hot.config.tenantId}/v2.0`)) {
      throw new Error(`iss ${String(payload.iss)} is not this tenant`);
    }
    return payload;
  }

  async inspect(token: string, requestBase: string): Promise<TokenInspection> {
    const trimmed = token.trim().replace(/^Bearer\s+/i, '');
    let header: Record<string, unknown> | null = null;
    let payload: JWTPayload | null = null;
    try {
      header = decodeProtectedHeader(trimmed) as Record<string, unknown>;
      payload = decodeJwt(trimmed);
    } catch (error) {
      return { header, payload, signature: 'invalid', error: `Not a JWT: ${(error as Error).message}` };
    }
    const times = {
      issuedAt: typeof payload.iat === 'number' ? new Date(payload.iat * 1000).toISOString() : undefined,
      expiresAt: typeof payload.exp === 'number' ? new Date(payload.exp * 1000).toISOString() : undefined,
      expired: typeof payload.exp === 'number' ? payload.exp * 1000 < Date.now() : undefined,
      issuerMatches: payload.iss === this.issuer(this.base(requestBase)),
    };
    if (header.kid && header.kid !== this.kid) {
      return { header, payload, signature: 'foreign', error: `kid ${String(header.kid)} is not this issuer's key (${this.kid})`, ...times };
    }
    try {
      // La firma se comprueba sin exigir vigencia: el inspector muestra la expiración aparte.
      const from = payload.nbf ?? payload.iat;
      await jwtVerify(trimmed, this.publicKey, { algorithms: ['RS256'], currentDate: from ? new Date((from + 1) * 1000) : new Date() });
      return { header, payload, signature: 'valid', ...times };
    } catch (error) {
      return { header, payload, signature: 'invalid', error: (error as Error).message, ...times };
    }
  }
}
