import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigStore, RealtimeService } from '@buswatch/shared-backend';
import type { EndpointDto, ImportSandboxDto, IntegrationDto, ScenarioDto, WebhookDto } from './sandbox.dto.js';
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

export interface WebhookTemplate extends WebhookDto {
  id: string;
  createdAt: string;
}

export interface SandboxState {
  integrations: Integration[];
  endpoints: MockEndpoint[];
  webhooks: WebhookTemplate[];
}

/** .buswatch-data/sandbox-state.config.json */
const STATE_FILE = 'sandbox-state';

@Injectable()
export class SandboxStateService implements OnModuleInit {
  private readonly logger = new Logger(SandboxStateService.name);
  private state: SandboxState = { integrations: [], endpoints: [], webhooks: [] };
  private saving: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: ConfigStore,
    private readonly realtime: RealtimeService,
  ) {}

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<SandboxState>(STATE_FILE);
    this.state = { integrations: saved?.value.integrations ?? [], endpoints: saved?.value.endpoints ?? [], webhooks: saved?.value.webhooks ?? [] };
    this.logger.log(`${this.state.integrations.length} integration(s), ${this.state.endpoints.length} endpoint(s), ${this.state.webhooks.length} webhook(s)`);
  }

  get(): SandboxState {
    return this.state;
  }

  private async commit(next: SandboxState): Promise<SandboxState> {
    this.state = next;
    this.saving = this.saving.then(() => this.store.write(STATE_FILE, this.state)).catch((error: unknown) => this.logger.error(`Could not save: ${String(error)}`));
    await this.saving;
    this.realtime.emit('sandbox', 'sandbox:state', { integrations: next.integrations.length, endpoints: next.endpoints.length, webhooks: next.webhooks.length });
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

  /** Borra la integración con sus endpoints y webhooks. */
  deleteIntegration(id: string): Promise<SandboxState> {
    this.integration(id);
    return this.commit({
      integrations: this.state.integrations.filter((item) => item.id !== id),
      endpoints: this.state.endpoints.filter((item) => item.integrationId !== id),
      webhooks: this.state.webhooks.filter((item) => item.integrationId !== id),
    });
  }

  private checkEndpoint(dto: EndpointDto, id?: string) {
    this.integration(dto.integrationId);
    if (!dto.scenarios.some((scenario) => scenario.id === dto.activeScenarioId)) throw new BadRequestException('activeScenarioId must be one of the scenarios');
    if (new Set(dto.scenarios.map((scenario) => scenario.id)).size !== dto.scenarios.length) throw new BadRequestException('Scenario ids must be unique');
    const clash = this.state.endpoints.find((item) => item.id !== id && item.integrationId === dto.integrationId && item.method === dto.method && item.path === dto.path);
    if (clash) throw new ConflictException(`${dto.method} ${dto.path} already exists in this integration`);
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

  saveWebhook(dto: WebhookDto, id?: string): Promise<SandboxState> {
    this.integration(dto.integrationId);
    const existing = id ? this.state.webhooks.find((item) => item.id === id) : undefined;
    if (id && !existing) throw new NotFoundException(`Webhook ${id} not found`);
    const value: WebhookTemplate = { ...dto, id: id ?? randomUUID(), createdAt: existing?.createdAt ?? new Date().toISOString() };
    return this.commit({ ...this.state, webhooks: id ? this.state.webhooks.map((item) => (item.id === id ? value : item)) : [...this.state.webhooks, value] });
  }

  deleteWebhook(id: string): Promise<SandboxState> {
    if (!this.state.webhooks.some((item) => item.id === id)) throw new NotFoundException(`Webhook ${id} not found`);
    return this.commit({ ...this.state, webhooks: this.state.webhooks.filter((item) => item.id !== id) });
  }

  replace(dto: ImportSandboxDto): Promise<SandboxState> {
    const namespaces = new Set<string>();
    for (const integration of dto.integrations) {
      if (namespaces.has(integration.namespace)) throw new ConflictException(`Duplicate namespace ${integration.namespace}`);
      namespaces.add(integration.namespace);
    }
    return this.commit({ integrations: dto.integrations, endpoints: dto.endpoints, webhooks: dto.webhooks });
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
