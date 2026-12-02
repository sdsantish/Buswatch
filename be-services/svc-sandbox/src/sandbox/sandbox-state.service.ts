import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigStore, RealtimeService } from '@buswatch/shared-backend';
import type { EndpointDto, EnvironmentDto, FolderDto, HttpRequestDto, ImportSandboxDto, IntegrationDto, LegacyWebhook, ScenarioDto } from './sandbox.dto.js';
import { migrateWebhook, type Environment, type HttpRequestDef } from './http-request.js';
import { matchPath } from './matching.js';

export interface Integration extends IntegrationDto {
  id: string;
  createdAt: string;
}

export type Scenario = ScenarioDto;

export interface MockEndpoint extends EndpointDto {
  id: string;
  createdAt: string;
}

export interface SandboxState {
  integrations: Integration[];
  endpoints: MockEndpoint[];
  /** Saved HTTP requests (they replaced the outbound webhooks, migrated on load and import). */
  requests: HttpRequestDef[];
  /** Folders that group the requests of an integration (nested through parentId). */
  folders: Folder[];
  environments: Environment[];
  activeEnvironmentId: string | null;
}

export interface Folder {
  id: string;
  integrationId: string;
  name: string;
  parentId: string | null;
}

interface StoredState extends Partial<SandboxState> {
  webhooks?: LegacyWebhook[];
}

const EMPTY: SandboxState = { integrations: [], endpoints: [], requests: [], folders: [], environments: [], activeEnvironmentId: null };

function normalize(saved: StoredState | undefined): SandboxState {
  const requests = [...(saved?.requests ?? []), ...(saved?.webhooks ?? []).map(migrateWebhook)];
  const environments = saved?.environments ?? [];
  const active = saved?.activeEnvironmentId && environments.some((item) => item.id === saved.activeEnvironmentId) ? saved.activeEnvironmentId : null;
  const folders = (saved?.folders ?? []).map((folder) => ({ ...folder, parentId: folder.parentId ?? null }));
  const folderIds = new Set(folders.map((folder) => folder.id));
  // A request or folder pointing at a folder that is not there goes back to the root.
  const placed = requests.map((request) => (request.folderId && !folderIds.has(request.folderId) ? { ...request, folderId: null } : request));
  const nested = folders.map((folder) => (folder.parentId && !folderIds.has(folder.parentId) ? { ...folder, parentId: null } : folder));
  return { integrations: saved?.integrations ?? [], endpoints: saved?.endpoints ?? [], requests: placed, folders: nested, environments, activeEnvironmentId: active };
}

/** .buswatch-data/sandbox-state.config.json */
const STATE_FILE = 'sandbox-state';

@Injectable()
export class SandboxStateService implements OnModuleInit {
  private readonly logger = new Logger(SandboxStateService.name);
  private state: SandboxState = EMPTY;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: ConfigStore,
    private readonly realtime: RealtimeService,
  ) {}

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<StoredState>(STATE_FILE);
    this.state = normalize(saved?.value);
    // Webhooks saved before requests existed are rewritten once as requests.
    if (saved?.value.webhooks?.length) await this.commit(this.state);
    this.logger.log(`${this.state.integrations.length} integration(s), ${this.state.endpoints.length} endpoint(s), ${this.state.requests.length} request(s), ${this.state.environments.length} environment(s)`);
  }

  get(): SandboxState {
    return this.state;
  }

  private async commit(next: SandboxState): Promise<SandboxState> {
    this.state = next;
    this.saving = this.saving.then(() => this.store.write(STATE_FILE, this.state)).catch((error: unknown) => this.logger.error(`Could not save: ${String(error)}`));
    await this.saving;
    this.realtime.emit('sandbox', 'sandbox:state', { integrations: next.integrations.length, endpoints: next.endpoints.length, requests: next.requests.length });
    return next;
  }

  private integration(id: string): Integration {
    const found = this.state.integrations.find((item) => item.id === id);
    if (!found) throw new NotFoundException(`Integration ${id} not found`);
    return found;
  }

  saveIntegration(dto: IntegrationDto, id?: string): Promise<SandboxState> {
    const clash = this.state.integrations.find((item) => item.namespace === dto.namespace && item.id !== id);
    if (clash) throw new ConflictException(`Namespace ${dto.namespace} is used by ${clash.name}`);
    const value: Integration = { id: id ?? randomUUID(), name: dto.name.trim(), namespace: dto.namespace, description: dto.description?.trim() || undefined, createdAt: id ? this.integration(id).createdAt : new Date().toISOString() };
    return this.commit({ ...this.state, integrations: id ? this.state.integrations.map((item) => (item.id === id ? value : item)) : [...this.state.integrations, value] });
  }

  /** Borra la integración con sus endpoints y requests (y los callbacks que apuntaban a ellas). */
  deleteIntegration(id: string): Promise<SandboxState> {
    this.integration(id);
    const removed = new Set(this.state.requests.filter((item) => item.integrationId === id).map((item) => item.id));
    return this.commit({
      ...this.state,
      integrations: this.state.integrations.filter((item) => item.id !== id),
      endpoints: this.withoutCallbacks(this.state.endpoints.filter((item) => item.integrationId !== id), removed),
      requests: this.state.requests.filter((item) => item.integrationId !== id),
      folders: this.state.folders.filter((item) => item.integrationId !== id),
    });
  }

  private withoutCallbacks(endpoints: MockEndpoint[], requestIds: Set<string>): MockEndpoint[] {
    if (!requestIds.size) return endpoints;
    return endpoints.map((endpoint) => ({
      ...endpoint,
      scenarios: endpoint.scenarios.map((scenario) =>
        scenario.callbacks?.some((callback) => requestIds.has(callback.requestId)) ? { ...scenario, callbacks: scenario.callbacks.filter((callback) => !requestIds.has(callback.requestId)) } : scenario,
      ),
    }));
  }

  private checkEndpoint(dto: EndpointDto, id?: string) {
    this.integration(dto.integrationId);
    if (!dto.scenarios.some((scenario) => scenario.id === dto.activeScenarioId)) throw new BadRequestException('activeScenarioId must be one of the scenarios');
    if (new Set(dto.scenarios.map((scenario) => scenario.id)).size !== dto.scenarios.length) throw new BadRequestException('Scenario ids must be unique');
    const clash = this.state.endpoints.find((item) => item.id !== id && item.integrationId === dto.integrationId && item.method === dto.method && item.path === dto.path);
    if (clash) throw new ConflictException(`${dto.method} ${dto.path} already exists in this integration`);
    for (const scenario of dto.scenarios) {
      for (const callback of scenario.callbacks ?? []) {
        if (!this.state.requests.some((item) => item.id === callback.requestId)) throw new BadRequestException(`Scenario "${scenario.name}": callback request ${callback.requestId} not found`);
      }
    }
  }

  saveEndpoint(dto: EndpointDto, id?: string): Promise<SandboxState> {
    this.checkEndpoint(dto, id);
    const existing = id ? this.state.endpoints.find((item) => item.id === id) : undefined;
    if (id && !existing) throw new NotFoundException(`Endpoint ${id} not found`);
    const value: MockEndpoint = { ...dto, id: id ?? randomUUID(), createdAt: existing?.createdAt ?? new Date().toISOString() };
    return this.commit({ ...this.state, endpoints: id ? this.state.endpoints.map((item) => (item.id === id ? value : item)) : [...this.state.endpoints, value] });
  }

  activate(id: string, scenarioId: string): Promise<SandboxState> {
    const endpoint = this.state.endpoints.find((item) => item.id === id);
    if (!endpoint) throw new NotFoundException(`Endpoint ${id} not found`);
    if (!endpoint.scenarios.some((scenario) => scenario.id === scenarioId)) throw new BadRequestException(`Scenario ${scenarioId} not found`);
    return this.commit({ ...this.state, endpoints: this.state.endpoints.map((item) => (item.id === id ? { ...item, activeScenarioId: scenarioId } : item)) });
  }

  deleteEndpoint(id: string): Promise<SandboxState> {
    if (!this.state.endpoints.some((item) => item.id === id)) throw new NotFoundException(`Endpoint ${id} not found`);
    return this.commit({ ...this.state, endpoints: this.state.endpoints.filter((item) => item.id !== id) });
  }

  request(id: string): HttpRequestDef {
    const found = this.state.requests.find((item) => item.id === id);
    if (!found) throw new NotFoundException(`Request ${id} not found`);
    return found;
  }

  saveRequest(dto: HttpRequestDto, id?: string): Promise<SandboxState> {
    this.integration(dto.integrationId);
    if (dto.folderId) this.checkFolderOf(dto.folderId, dto.integrationId);
    const existing = id ? this.request(id) : undefined;
    const value: HttpRequestDef = { ...dto, folderId: dto.folderId || null, id: id ?? randomUUID(), createdAt: existing?.createdAt ?? new Date().toISOString() };
    return this.commit({ ...this.state, requests: id ? this.state.requests.map((item) => (item.id === id ? value : item)) : [...this.state.requests, value] });
  }

  /** Also drops it from the scenarios that fired it as a callback. */
  deleteRequest(id: string): Promise<SandboxState> {
    this.request(id);
    return this.commit({ ...this.state, requests: this.state.requests.filter((item) => item.id !== id), endpoints: this.withoutCallbacks(this.state.endpoints, new Set([id])) });
  }

  private folder(id: string): Folder {
    const found = this.state.folders.find((item) => item.id === id);
    if (!found) throw new NotFoundException(`Folder ${id} not found`);
    return found;
  }

  private checkFolderOf(folderId: string, integrationId: string): Folder {
    const folder = this.folder(folderId);
    if (folder.integrationId !== integrationId) throw new BadRequestException('The folder belongs to another integration');
    return folder;
  }

  saveFolder(dto: FolderDto, id?: string): Promise<SandboxState> {
    this.integration(dto.integrationId);
    const existing = id ? this.folder(id) : undefined;
    if (existing && existing.integrationId !== dto.integrationId) throw new BadRequestException('A folder cannot move to another integration');
    const parentId = dto.parentId || null;
    if (parentId) {
      this.checkFolderOf(parentId, dto.integrationId);
      // A folder cannot go inside itself or one of its own subfolders.
      for (let current: string | null = parentId; current; current = this.folder(current).parentId) {
        if (current === id) throw new BadRequestException('A folder cannot be moved inside itself');
      }
    }
    const value: Folder = { id: id ?? randomUUID(), integrationId: dto.integrationId, name: dto.name.trim(), parentId };
    return this.commit({ ...this.state, folders: id ? this.state.folders.map((item) => (item.id === id ? value : item)) : [...this.state.folders, value] });
  }

  /** Its requests and subfolders move up to its parent, so nothing is lost. */
  deleteFolder(id: string): Promise<SandboxState> {
    const folder = this.folder(id);
    return this.commit({
      ...this.state,
      folders: this.state.folders.filter((item) => item.id !== id).map((item) => (item.parentId === id ? { ...item, parentId: folder.parentId } : item)),
      requests: this.state.requests.map((item) => (item.folderId === id ? { ...item, folderId: folder.parentId } : item)),
    });
  }

  environment(id: string): Environment {
    const found = this.state.environments.find((item) => item.id === id);
    if (!found) throw new NotFoundException(`Environment ${id} not found`);
    return found;
  }

  activeEnvironment(): Environment | undefined {
    return this.state.environments.find((item) => item.id === this.state.activeEnvironmentId);
  }

  saveEnvironment(dto: EnvironmentDto, id?: string): Promise<SandboxState> {
    if (id) this.environment(id);
    const clash = this.state.environments.find((item) => item.name.toLowerCase() === dto.name.trim().toLowerCase() && item.id !== id);
    if (clash) throw new ConflictException(`Environment ${dto.name} already exists`);
    const value: Environment = { id: id ?? randomUUID(), name: dto.name.trim(), variables: dto.variables };
    const environments = id ? this.state.environments.map((item) => (item.id === id ? value : item)) : [...this.state.environments, value];
    // The first environment created becomes the active one.
    return this.commit({ ...this.state, environments, activeEnvironmentId: this.state.activeEnvironmentId ?? value.id });
  }

  deleteEnvironment(id: string): Promise<SandboxState> {
    this.environment(id);
    return this.commit({
      ...this.state,
      environments: this.state.environments.filter((item) => item.id !== id),
      activeEnvironmentId: this.state.activeEnvironmentId === id ? null : this.state.activeEnvironmentId,
    });
  }

  activateEnvironment(id: string | null): Promise<SandboxState> {
    if (id) this.environment(id);
    return this.commit({ ...this.state, activeEnvironmentId: id });
  }

  replace(dto: ImportSandboxDto): Promise<SandboxState> {
    const namespaces = new Set<string>();
    for (const integration of dto.integrations) {
      if (namespaces.has(integration.namespace)) throw new ConflictException(`Duplicate namespace ${integration.namespace}`);
      namespaces.add(integration.namespace);
    }
    return this.commit(
      normalize({
        integrations: dto.integrations,
        endpoints: dto.endpoints,
        requests: dto.requests,
        webhooks: dto.webhooks,
        folders: dto.folders?.map((folder) => ({ ...folder, parentId: folder.parentId ?? null })),
        environments: dto.environments,
        activeEnvironmentId: dto.activeEnvironmentId ?? null,
      }),
    );
  }

  /** Endpoint más específico del namespace para el método y la ruta. */
  resolve(namespace: string, method: string, path: string) {
    const integration = this.state.integrations.find((item) => item.namespace === namespace);
    if (!integration) return { integration: undefined, match: undefined };
    let best: { endpoint: MockEndpoint; params: Record<string, string>; score: number } | undefined;
    for (const endpoint of this.state.endpoints) {
      if (endpoint.integrationId !== integration.id) continue;
      if (endpoint.method !== 'ANY' && endpoint.method !== method && !(method === 'HEAD' && endpoint.method === 'GET')) continue;
      const matched = matchPath(endpoint.path, path);
      if (!matched) continue;
      const score = matched.score + (endpoint.method === 'ANY' ? 0 : 0.5);
      if (!best || score > best.score) best = { endpoint, params: matched.params, score };
    }
    return { integration, match: best };
  }
}
