import { ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { ConfigStore, RealtimeService } from '@buswatch/shared-backend';
import type { CreateAppDto, CreateAssignmentDto, ImportStateDto, UpsertApiDto } from './gateway.dto.js';
import { ROLE_DEFINITIONS } from './rbac.js';

export interface AppRegistration {
  id: string;
  name: string;
  clientId: string;
  clientSecret: string;
  ttlMinutes: number;
  roles: string[];
  scopes: string[];
  createdAt: string;
}

export interface ApiRoute {
  id: string;
  name: string;
  prefix: string;
  targetUrl: string;
  requireSubscription: boolean;
  /** Header that carries the subscription key (Azure: subscriptionKeyParameterNames.header). Lowercase. */
  subscriptionKeyHeader?: string;
  requireJwt: boolean;
  requiredAudience?: string;
  requiredScopes: string[];
  injectHeaders: Record<string, string>;
  removeHeaders: string[];
  createdAt: string;
}

export interface SubscriptionKey {
  id: string;
  name: string;
  key: string;
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
  useCount?: number;
}

/** User-assigned managed identity: what apps get with ManagedIdentityCredential + clientId. */
export interface ManagedIdentity {
  id: string;
  name: string;
  clientId: string;
  /** principalId (object id): the oid claim of its tokens. */
  principalId: string;
  createdAt: string;
}

/** Role assignment on a data-plane scope: principal (clientId of an identity or app) + role + resource ('*' = account). */
export interface RoleAssignment {
  id: string;
  principalClientId: string;
  role: string;
  resource: string;
  createdAt: string;
}

export interface GatewayState {
  apps: AppRegistration[];
  apis: ApiRoute[];
  keys: SubscriptionKey[];
  identities: ManagedIdentity[];
  assignments: RoleAssignment[];
}

/** Archivo .buswatch-data/gateway-state.config.json (escritura atómica de ConfigStore). */
const STATE_FILE = 'gateway-state';

/** Fuente de verdad de App Registrations, APIs y Subscription Keys: persiste en disco y avisa a la sala gateway. */
@Injectable()
export class GatewayStateService implements OnModuleInit {
  private readonly logger = new Logger(GatewayStateService.name);
  private state: GatewayState = { apps: [], apis: [], keys: [], identities: [], assignments: [] };
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: ConfigStore,
    private readonly realtime: RealtimeService,
  ) {}

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<GatewayState>(STATE_FILE);
    const value = saved?.value;
    this.state = { apps: value?.apps ?? [], apis: value?.apis ?? [], keys: value?.keys ?? [], identities: value?.identities ?? [], assignments: value?.assignments ?? [] };
    this.logger.log(`${this.state.apps.length} app(s), ${this.state.identities.length} identity(ies), ${this.state.assignments.length} role assignment(s), ${this.state.apis.length} API(s), ${this.state.keys.length} key(s)`);
  }

  get(): GatewayState {
    return this.state;
  }

  private async commit(next: GatewayState, broadcast = true): Promise<GatewayState> {
    this.state = next;
    this.saving = this.saving.then(() => this.store.write(STATE_FILE, this.state)).catch((error: unknown) => this.logger.error(`Could not save the gateway state: ${String(error)}`));
    await this.saving;
    if (broadcast) this.realtime.emit('gateway', 'gateway:state', { apps: next.apps.length, apis: next.apis.length, keys: next.keys.length });
    return next;
  }

  createApp(dto: CreateAppDto): Promise<GatewayState> {
    const app: AppRegistration = {
      id: randomUUID(),
      name: dto.name.trim(),
      clientId: randomUUID(),
      clientSecret: randomBytes(30).toString('base64url'),
      ttlMinutes: dto.ttlMinutes,
      roles: unique(dto.roles),
      scopes: unique(dto.scopes),
      createdAt: new Date().toISOString(),
    };
    return this.commit({ ...this.state, apps: [...this.state.apps, app] });
  }

  rotateSecret(id: string): Promise<GatewayState> {
    this.findApp(id);
    return this.commit({ ...this.state, apps: this.state.apps.map((app) => (app.id === id ? { ...app, clientSecret: randomBytes(30).toString('base64url') } : app)) });
  }

  deleteApp(id: string): Promise<GatewayState> {
    const { clientId } = this.findApp(id);
    return this.commit({ ...this.state, apps: this.state.apps.filter((app) => app.id !== id), assignments: this.state.assignments.filter((item) => item.principalClientId !== clientId) });
  }

  findApp(id: string): AppRegistration {
    const app = this.state.apps.find((item) => item.id === id);
    if (!app) throw new NotFoundException(`App registration ${id} not found`);
    return app;
  }

  appByClientId(clientId: string): AppRegistration | undefined {
    return this.state.apps.find((app) => app.clientId === clientId);
  }

  upsertApi(dto: UpsertApiDto, id?: string): Promise<GatewayState> {
    const clash = this.state.apis.find((api) => api.prefix === dto.prefix && api.id !== id);
    if (clash) throw new ConflictException(`/apim/${dto.prefix} is already used by ${clash.name}`);
    const api: ApiRoute = {
      id: id ?? randomUUID(),
      name: dto.name.trim(),
      prefix: dto.prefix,
      targetUrl: dto.targetUrl.replace(/\/+$/, ''),
      requireSubscription: dto.requireSubscription,
      subscriptionKeyHeader: dto.subscriptionKeyHeader?.trim().toLowerCase() || undefined,
      requireJwt: dto.requireJwt,
      requiredAudience: dto.requiredAudience?.trim() || undefined,
      requiredScopes: unique(dto.requiredScopes),
      injectHeaders: Object.fromEntries(Object.entries(dto.injectHeaders).map(([key, value]) => [key.trim(), String(value)]).filter(([key]) => key)),
      removeHeaders: unique(dto.removeHeaders.map((header) => header.toLowerCase())),
      createdAt: id ? this.findApi(id).createdAt : new Date().toISOString(),
    };
    const apis = id ? this.state.apis.map((item) => (item.id === id ? api : item)) : [...this.state.apis, api];
    return this.commit({ ...this.state, apis });
  }

  deleteApi(id: string): Promise<GatewayState> {
    this.findApi(id);
    return this.commit({ ...this.state, apis: this.state.apis.filter((api) => api.id !== id) });
  }

  findApi(id: string): ApiRoute {
    const api = this.state.apis.find((item) => item.id === id);
    if (!api) throw new NotFoundException(`API ${id} not found`);
    return api;
  }

  apiByPrefix(prefix: string): ApiRoute | undefined {
    return this.state.apis.find((api) => api.prefix === prefix);
  }

  /** value: a given key (as Azure lets you set a subscription's primary key), otherwise a random one. */
  createKey(name: string, value?: string): Promise<GatewayState> {
    if (value && this.keyByValue(value)) throw new ConflictException('Another subscription already uses that key');
    const key: SubscriptionKey = { id: randomUUID(), name: name.trim(), key: value || randomBytes(16).toString('hex'), active: true, createdAt: new Date().toISOString(), useCount: 0 };
    return this.commit({ ...this.state, keys: [...this.state.keys, key] });
  }

  setKeyActive(id: string, active: boolean): Promise<GatewayState> {
    if (!this.state.keys.some((key) => key.id === id)) throw new NotFoundException(`Subscription key ${id} not found`);
    return this.commit({ ...this.state, keys: this.state.keys.map((key) => (key.id === id ? { ...key, active } : key)) });
  }

  deleteKey(id: string): Promise<GatewayState> {
    if (!this.state.keys.some((key) => key.id === id)) throw new NotFoundException(`Subscription key ${id} not found`);
    return this.commit({ ...this.state, keys: this.state.keys.filter((key) => key.id !== id) });
  }

  keyByValue(value: string): SubscriptionKey | undefined {
    return this.state.keys.find((key) => key.key === value);
  }

  /** Uso real de la clave (sin difundir: lo refleja el log de tráfico). */
  touchKey(id: string): void {
    const at = new Date().toISOString();
    void this.commit({ ...this.state, keys: this.state.keys.map((key) => (key.id === id ? { ...key, lastUsedAt: at, useCount: (key.useCount ?? 0) + 1 } : key)) }, false);
  }

  createIdentity(name: string, clientId?: string): Promise<GatewayState> {
    const wanted = clientId?.toLowerCase();
    if (wanted && (this.identityByClientId(wanted) || this.appByClientId(wanted))) throw new ConflictException(`clientId ${wanted} is already used by another identity or app`);
    const identity: ManagedIdentity = { id: randomUUID(), name: name.trim(), clientId: wanted ?? randomUUID(), principalId: randomUUID(), createdAt: new Date().toISOString() };
    return this.commit({ ...this.state, identities: [...this.state.identities, identity] });
  }

  deleteIdentity(id: string): Promise<GatewayState> {
    const identity = this.state.identities.find((item) => item.id === id);
    if (!identity) throw new NotFoundException(`Managed identity ${id} not found`);
    return this.commit({
      ...this.state,
      identities: this.state.identities.filter((item) => item.id !== id),
      assignments: this.state.assignments.filter((item) => item.principalClientId !== identity.clientId),
    });
  }

  identityByClientId(clientId: string): ManagedIdentity | undefined {
    return this.state.identities.find((item) => item.clientId === clientId);
  }

  createAssignment(dto: CreateAssignmentDto): Promise<GatewayState> {
    const known = this.identityByClientId(dto.principalClientId) ?? this.appByClientId(dto.principalClientId);
    if (!known) throw new NotFoundException(`No managed identity or app registration has clientId ${dto.principalClientId}`);
    const resource = dto.resource.trim();
    if (this.state.assignments.some((item) => item.principalClientId === dto.principalClientId && item.role === dto.role && item.resource === resource)) {
      throw new ConflictException(`${known.name} already has ${dto.role} on ${resource === '*' ? 'the account' : resource}`);
    }
    const assignment: RoleAssignment = { id: randomUUID(), principalClientId: dto.principalClientId, role: dto.role, resource, createdAt: new Date().toISOString() };
    return this.commit({ ...this.state, assignments: [...this.state.assignments, assignment] });
  }

  deleteAssignment(id: string): Promise<GatewayState> {
    if (!this.state.assignments.some((item) => item.id === id)) throw new NotFoundException(`Role assignment ${id} not found`);
    return this.commit({ ...this.state, assignments: this.state.assignments.filter((item) => item.id !== id) });
  }

  /** Effective grants for the Storage proxy: one entry per assignment with the role's service and actions. */
  grants() {
    return this.state.assignments.flatMap((item) => {
      const definition = ROLE_DEFINITIONS[item.role];
      return definition ? [{ principalClientId: item.principalClientId, role: item.role, service: definition.service, resource: item.resource, actions: definition.actions }] : [];
    });
  }

  replace(dto: ImportStateDto): Promise<GatewayState> {
    const prefixes = new Set<string>();
    for (const api of dto.apis) {
      if (prefixes.has(api.prefix)) throw new ConflictException(`Duplicate API prefix ${api.prefix}`);
      prefixes.add(api.prefix);
    }
    return this.commit({
      apps: dto.apps.map((app) => ({ ...app, roles: unique(app.roles), scopes: unique(app.scopes) })),
      apis: dto.apis.map((api) => ({ ...api, targetUrl: api.targetUrl.replace(/\/+$/, ''), requiredScopes: unique(api.requiredScopes), removeHeaders: unique(api.removeHeaders) })),
      keys: dto.keys,
      identities: dto.identities ?? [],
      assignments: dto.assignments ?? [],
    });
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
