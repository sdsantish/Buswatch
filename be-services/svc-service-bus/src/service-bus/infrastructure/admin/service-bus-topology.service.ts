import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { ServiceBusAdministrationClient, type QueueProperties, type SubscriptionProperties, type TopicProperties } from '@azure/service-bus';
import { RealtimeService } from '@buswatch/shared-backend';
import type { ServiceBusEntity, ServiceBusEntityType } from '../../domain/entities/event-message.entity.js';
import { ServiceBusConfigService } from '../config/service-bus.config.js';

export interface QueueSpec {
  name: string;
  requiresSession?: boolean;
  maxDeliveryCount?: number;
  lockDuration?: string;
  defaultMessageTimeToLive?: string;
  requiresDuplicateDetection?: boolean;
  duplicateDetectionHistoryTimeWindow?: string;
  deadLetteringOnMessageExpiration?: boolean;
}

export interface TopicSpec {
  name: string;
  defaultMessageTimeToLive?: string;
  requiresDuplicateDetection?: boolean;
  duplicateDetectionHistoryTimeWindow?: string;
}

export interface SubscriptionSpec {
  name: string;
  requiresSession?: boolean;
  maxDeliveryCount?: number;
  lockDuration?: string;
  defaultMessageTimeToLive?: string;
  deadLetteringOnMessageExpiration?: boolean;
  /** Filtro SQL de la regla $Default (vacío = recibe todo). */
  sqlFilter?: string;
}

export interface TopologyChange {
  action: 'created' | 'deleted';
  kind: 'queue' | 'topic' | 'subscription';
  name: string;
  topic?: string;
  /** Se escribió en el config.json del emulador (sobrevive a reinicios del emulador). */
  persisted: boolean;
  persistError?: string;
}

type Json = Record<string, unknown>;
interface UserConfig {
  UserConfig?: { Namespaces?: Array<{ Name?: string; Queues?: Json[]; Topics?: Json[] }>; Logging?: unknown };
}

/** La topología cambia poco: una ventana corta evita listar el emulador en cada peek o conteo. */
const CACHE_MS = 2000;

/**
 * Topología de Service Bus.
 * - Lectura: la API de administración del emulador (lo que existe de verdad, incluido lo creado por otras apps);
 *   si no responde, el config.json que lee el emulador al arrancar.
 * - Escritura: crea o borra en caliente por la API de administración y, además, lo escribe en ese config.json:
 *   el emulador pierde lo creado por API al reiniciarse y vuelve a construir todo desde ese archivo.
 * - Editar propiedades de una entidad existente no se ofrece: el emulador no soporta updateQueue/updateTopic.
 */
@Injectable()
export class ServiceBusTopologyService {
  private readonly logger = new Logger(ServiceBusTopologyService.name);
  private adminClient?: { connectionString: string; client: ServiceBusAdministrationClient };
  private cache?: { at: number; entities: ServiceBusEntity[]; source: 'emulator' | 'config' };
  private writing: Promise<unknown> = Promise.resolve();
  /** Sube en cada cambio: una lectura que empezó antes no puede volver a guardar la topología vieja en caché. */
  private generation = 0;

  constructor(
    private readonly hot: ServiceBusConfigService,
    private readonly realtime: RealtimeService,
  ) {}

  private get client(): ServiceBusAdministrationClient {
    const connectionString = this.hot.config.managementConnectionString;
    if (this.adminClient?.connectionString !== connectionString) {
      this.adminClient = { connectionString, client: new ServiceBusAdministrationClient(connectionString) };
    }
    return this.adminClient.client;
  }

  invalidate(): void {
    this.generation += 1;
    this.cache = undefined;
  }

  async list(): Promise<ServiceBusEntity[]> {
    return (await this.snapshot()).entities;
  }

  /** Entidades y de dónde salieron (la UI avisa si es el archivo porque la API no respondió). */
  async snapshot(): Promise<{ entities: ServiceBusEntity[]; source: 'emulator' | 'config' }> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache;
    const generation = this.generation;
    let result: { entities: ServiceBusEntity[]; source: 'emulator' | 'config' };
    try {
      result = { entities: await this.fromEmulator(), source: 'emulator' };
    } catch (error) {
      this.logger.debug(`Management API unavailable (${(error as Error).message}); using ${this.hot.config.configPath}`);
      result = { entities: await this.fromConfigFile(), source: 'config' };
    }
    if (generation === this.generation) this.cache = { ...result, at: Date.now() };
    return result;
  }

  private async fromEmulator(): Promise<ServiceBusEntity[]> {
    const client = this.client;
    const entities: ServiceBusEntity[] = [];
    for await (const queue of client.listQueues()) {
      entities.push({
        name: queue.name,
        type: 'queue',
        requiresSession: queue.requiresSession,
        maxDeliveryCount: queue.maxDeliveryCount,
        duplicateDetectionWindow: queue.requiresDuplicateDetection ? queue.duplicateDetectionHistoryTimeWindow : undefined,
        subscriptions: [],
      });
    }
    const topics: TopicProperties[] = [];
    for await (const topic of client.listTopics()) topics.push(topic);
    // Las suscripciones de cada topic se piden en paralelo (una llamada por topic).
    const withSubscriptions = await Promise.all(
      topics.map(async (topic): Promise<ServiceBusEntity> => {
        const subscriptions: ServiceBusEntity['subscriptions'] = [];
        for await (const subscription of client.listSubscriptions(topic.name)) {
          subscriptions.push({ name: subscription.subscriptionName, requiresSession: subscription.requiresSession, maxDeliveryCount: subscription.maxDeliveryCount });
        }
        return {
          name: topic.name,
          type: 'topic',
          requiresSession: false,
          duplicateDetectionWindow: topic.requiresDuplicateDetection ? topic.duplicateDetectionHistoryTimeWindow : undefined,
          subscriptions,
        };
      }),
    );
    return [...entities, ...withSubscriptions];
  }

  private async readConfigFile(): Promise<UserConfig> {
    return JSON.parse(await readFile(this.hot.config.configPath, 'utf8')) as UserConfig;
  }

  private async fromConfigFile(): Promise<ServiceBusEntity[]> {
    const namespaces = (await this.readConfigFile()).UserConfig?.Namespaces;
    if (!Array.isArray(namespaces)) throw new Error('Service Bus config must contain a UserConfig.Namespaces array');
    const props = (entity: Json) => (entity.Properties ?? {}) as Json;
    const map = (entity: Json, type: ServiceBusEntityType): ServiceBusEntity => {
      if (typeof entity.Name !== 'string' || !entity.Name) throw new Error(`Invalid ${type} entry in Service Bus config`);
      const p = props(entity);
      return {
        name: entity.Name,
        type,
        requiresSession: p.RequiresSession === true,
        maxDeliveryCount: typeof p.MaxDeliveryCount === 'number' ? p.MaxDeliveryCount : undefined,
        duplicateDetectionWindow: p.RequiresDuplicateDetection === true && typeof p.DuplicateDetectionHistoryTimeWindow === 'string' ? p.DuplicateDetectionHistoryTimeWindow : undefined,
        subscriptions: Array.isArray(entity.Subscriptions)
          ? (entity.Subscriptions as Json[]).map((sub) => {
              if (typeof sub.Name !== 'string' || !sub.Name) throw new Error(`Invalid subscription for topic ${String(entity.Name)}`);
              const sp = props(sub);
              return { name: sub.Name, requiresSession: sp.RequiresSession === true, maxDeliveryCount: typeof sp.MaxDeliveryCount === 'number' ? sp.MaxDeliveryCount : undefined };
            })
          : [],
      };
    };
    return namespaces.flatMap((namespace) => [...(namespace.Queues ?? []).map((q) => map(q, 'queue')), ...(namespace.Topics ?? []).map((t) => map(t, 'topic'))]);
  }

  /** Errores de la API de administración traducidos a algo accionable. */
  private async admin<T>(run: (client: ServiceBusAdministrationClient) => Promise<T>): Promise<T> {
    try {
      return await run(this.client);
    } catch (error) {
      const code = (error as { code?: string }).code;
      const message = (error as Error).message.split('\n')[0];
      if (code === 'MessageEntityAlreadyExistsError') throw new ConflictException(message);
      if (code === 'MessageEntityNotFoundError') throw new NotFoundException(message);
      if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|socket hang up/i.test(message)) {
        throw new ServiceUnavailableException(`The emulator management API is not reachable (${this.hot.config.managementConnectionString.split(';')[0]}): ${message}`);
      }
      throw new BadRequestException(message);
    }
  }

  /** Escritura atómica del config.json, serializada; el resultado dice si quedó persistido. */
  private async persist(mutate: (namespace: { Queues: Json[]; Topics: Json[] }) => void): Promise<{ persisted: boolean; persistError?: string }> {
    const task = this.writing.then(async () => {
      const path = this.hot.config.configPath;
      const config = await this.readConfigFile();
      const namespaces = config.UserConfig?.Namespaces;
      if (!Array.isArray(namespaces) || namespaces.length === 0) throw new Error(`${path} has no UserConfig.Namespaces`);
      const namespace = namespaces[0];
      namespace.Queues ??= [];
      namespace.Topics ??= [];
      mutate(namespace as { Queues: Json[]; Topics: Json[] });
      const temp = `${path}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temp, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
      await rename(temp, path);
    });
    this.writing = task.catch(() => undefined);
    try {
      await task;
      return { persisted: true };
    } catch (error) {
      const persistError = `Applied in the emulator but not saved to ${this.hot.config.configPath}: ${(error as Error).message}. It will be lost when the emulator restarts.`;
      this.logger.warn(persistError);
      return { persisted: false, persistError };
    }
  }

  private announce(change: TopologyChange): TopologyChange {
    this.invalidate();
    this.realtime.emit('sb', 'sb:topology', change);
    return change;
  }

  async createQueue(spec: QueueSpec): Promise<TopologyChange> {
    const options: Partial<QueueProperties> = clean({
      requiresSession: spec.requiresSession,
      maxDeliveryCount: spec.maxDeliveryCount,
      lockDuration: spec.lockDuration,
      defaultMessageTimeToLive: spec.defaultMessageTimeToLive,
      requiresDuplicateDetection: spec.requiresDuplicateDetection,
      duplicateDetectionHistoryTimeWindow: spec.duplicateDetectionHistoryTimeWindow,
      deadLetteringOnMessageExpiration: spec.deadLetteringOnMessageExpiration,
    });
    await this.admin((client) => client.createQueue(spec.name, options));
    const saved = await this.persist((namespace) => {
      namespace.Queues = namespace.Queues.filter((queue) => queue.Name !== spec.name);
      namespace.Queues.push({ Name: spec.name, Properties: toConfigProperties(options) });
    });
    return this.announce({ action: 'created', kind: 'queue', name: spec.name, ...saved });
  }

  async createTopic(spec: TopicSpec): Promise<TopologyChange> {
    const options: Partial<TopicProperties> = clean({
      defaultMessageTimeToLive: spec.defaultMessageTimeToLive,
      requiresDuplicateDetection: spec.requiresDuplicateDetection,
      duplicateDetectionHistoryTimeWindow: spec.duplicateDetectionHistoryTimeWindow,
    });
    await this.admin((client) => client.createTopic(spec.name, options));
    const saved = await this.persist((namespace) => {
      namespace.Topics = namespace.Topics.filter((topic) => topic.Name !== spec.name);
      namespace.Topics.push({ Name: spec.name, Properties: toConfigProperties(options), Subscriptions: [] });
    });
    return this.announce({ action: 'created', kind: 'topic', name: spec.name, ...saved });
  }

  async createSubscription(topic: string, spec: SubscriptionSpec): Promise<TopologyChange> {
    const options: Partial<SubscriptionProperties> = clean({
      requiresSession: spec.requiresSession,
      maxDeliveryCount: spec.maxDeliveryCount,
      lockDuration: spec.lockDuration,
      defaultMessageTimeToLive: spec.defaultMessageTimeToLive,
      deadLetteringOnMessageExpiration: spec.deadLetteringOnMessageExpiration,
    });
    const filter = spec.sqlFilter?.trim();
    await this.admin(async (client) => {
      await client.createSubscription(topic, spec.name, filter ? { ...options, defaultRuleOptions: { name: '$Default', filter: { sqlExpression: filter } } } : options);
    });
    const saved = await this.persist((namespace) => {
      const entry = namespace.Topics.find((item) => item.Name === topic);
      if (!entry) throw new Error(`topic ${topic} is not in the config file`);
      const subscriptions = ((entry.Subscriptions as Json[] | undefined) ?? []).filter((sub) => sub.Name !== spec.name);
      subscriptions.push({
        Name: spec.name,
        Properties: toConfigProperties(options),
        ...(filter ? { Rules: [{ Name: '$Default', Properties: { FilterType: 'Sql', SqlFilter: { SqlExpression: filter } } }] } : {}),
      });
      entry.Subscriptions = subscriptions;
    });
    return this.announce({ action: 'created', kind: 'subscription', name: spec.name, topic, ...saved });
  }

  /** El emulador responde 400 genérico al borrar algo inexistente: se comprueba antes para devolver 404. */
  private async mustExist(check: () => Promise<boolean>, message: string): Promise<void> {
    if (!(await this.admin(check))) throw new NotFoundException(message);
  }

  async deleteQueue(name: string): Promise<TopologyChange> {
    await this.mustExist(() => this.client.queueExists(name), `Queue ${name} does not exist`);
    await this.admin((client) => client.deleteQueue(name));
    this.hot.pool.forget(name);
    const saved = await this.persist((namespace) => {
      namespace.Queues = namespace.Queues.filter((queue) => queue.Name !== name);
    });
    return this.announce({ action: 'deleted', kind: 'queue', name, ...saved });
  }

  async deleteTopic(name: string): Promise<TopologyChange> {
    await this.mustExist(() => this.client.topicExists(name), `Topic ${name} does not exist`);
    await this.admin((client) => client.deleteTopic(name));
    this.hot.pool.forget(name);
    const saved = await this.persist((namespace) => {
      namespace.Topics = namespace.Topics.filter((topic) => topic.Name !== name);
    });
    return this.announce({ action: 'deleted', kind: 'topic', name, ...saved });
  }

  async deleteSubscription(topic: string, name: string): Promise<TopologyChange> {
    await this.mustExist(() => this.client.subscriptionExists(topic, name), `Subscription ${topic}/${name} does not exist`);
    await this.admin((client) => client.deleteSubscription(topic, name));
    this.hot.pool.forget(topic, name);
    const saved = await this.persist((namespace) => {
      const entry = namespace.Topics.find((item) => item.Name === topic);
      if (entry && Array.isArray(entry.Subscriptions)) entry.Subscriptions = (entry.Subscriptions as Json[]).filter((sub) => sub.Name !== name);
    });
    return this.announce({ action: 'deleted', kind: 'subscription', name, topic, ...saved });
  }
}

function clean<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined && item !== '')) as T;
}

/** Propiedades del SDK (camelCase) al formato UserConfig del emulador (PascalCase). */
function toConfigProperties(options: object): Json {
  return Object.fromEntries(Object.entries(options).map(([key, value]) => [key.charAt(0).toUpperCase() + key.slice(1), value]));
}
