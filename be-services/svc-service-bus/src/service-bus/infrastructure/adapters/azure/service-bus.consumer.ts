import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Long from 'long';
import { readFile } from 'node:fs/promises';
import {
  ServiceBusClient,
  type ServiceBusReceivedMessage,
  type ServiceBusReceiver,
  type ServiceBusSessionReceiver,
} from '@azure/service-bus';
import type {
  EventMessage,
  EntityStats,
  EntityTarget,
  OutgoingMessage,
  PeekResult,
  ServiceBusEntity,
  ServiceBusEntityType,
  SubQueue,
} from '../../../domain/entities/event-message.entity.js';
import type { EventRepository } from '../../../domain/repositories/event-repository.interface.js';
import { ServiceBusConfigService } from '../../config/service-bus.config.js';
import { toEventMessage } from './service-bus.mapper.js';

interface ConfiguredEntity {
  Name?: unknown;
  Properties?: {
    RequiresSession?: unknown;
    MaxDeliveryCount?: unknown;
    RequiresDuplicateDetection?: unknown;
    DuplicateDetectionHistoryTimeWindow?: unknown;
  };
  Subscriptions?: unknown;
}

const PEEK_PAGE = 100;
const MAX_SESSIONS = 50;
const PURGE_CAP = 10_000;
const DELETE_SCAN_CAP = 1_000;

@Injectable()
export class ServiceBusConsumer implements EventRepository {
  private readonly sessionLocks = new Map<string, Promise<void>>();

  constructor(private readonly hot: ServiceBusConfigService) {}

  /** Cliente vigente del pool AMQP (se recrea al cambiar la cadena de conexión). */
  private get sb(): ServiceBusClient {
    return this.hot.pool.client;
  }

  private get settings() {
    return this.hot.config;
  }

  async listEntities(): Promise<ServiceBusEntity[]> {
    const config = await this.readConfig();
    const namespaces = config.UserConfig?.Namespaces;
    if (!Array.isArray(namespaces)) {
      throw new Error('Service Bus config must contain a UserConfig.Namespaces array');
    }

    return namespaces.flatMap((namespace: Record<string, unknown>) => {
      const queues = Array.isArray(namespace.Queues) ? namespace.Queues : [];
      const topics = Array.isArray(namespace.Topics) ? namespace.Topics : [];
      return [
        ...queues.map((entity) => this.mapEntity(entity, 'queue')),
        ...topics.map((entity) => this.mapEntity(entity, 'topic')),
      ];
    });
  }

  async peekMessages(target: EntityTarget, subQueue: SubQueue, maxMessages: number): Promise<PeekResult> {
    if (!Number.isInteger(maxMessages) || maxMessages < 1 || maxMessages > 250) {
      throw new BadRequestException('maxMessages must be an integer between 1 and 250');
    }
    const requiresSession = await this.requiresSession(target);
    const all =
      requiresSession && subQueue === 'active'
        ? await this.peekAllSessions(target)
        : await this.peekPooled(target, subQueue);

    all.sort((a, b) => Number(BigInt(String(b.sequenceNumber ?? 0)) - BigInt(String(a.sequenceNumber ?? 0))));
    return {
      messages: all.slice(0, maxMessages).map(toEventMessage),
      total: all.length,
      capped: all.length >= this.settings.countCap,
    };
  }

  async stats(): Promise<EntityStats[]> {
    const entities = await this.listEntities();
    const targets = entities.flatMap<{ target: EntityTarget; requiresSession: boolean }>(
      (entity) =>
        entity.type === 'queue'
          ? [{ target: { entityType: entity.type, entityName: entity.name }, requiresSession: entity.requiresSession }]
          : entity.subscriptions.map((subscription) => ({
              target: { entityType: entity.type, entityName: entity.name, subscriptionName: subscription.name },
              requiresSession: subscription.requiresSession,
            })),
    );

    return Promise.all(
      targets.map(async ({ target, requiresSession }): Promise<EntityStats> => {
        try {
          const [active, deadLetter] = await Promise.all([
            requiresSession
              ? this.peekAllSessions(target)
              : this.peekPooled(target, 'active'),
            this.peekPooled(target, 'deadLetter'),
          ]);
          return {
            ...target,
            active: active.length,
            deadLetter: deadLetter.length,
            activeCapped: active.length >= this.settings.countCap,
            deadLetterCapped: deadLetter.length >= this.settings.countCap,
          };
        } catch (error) {
          return {
            ...target,
            active: null,
            deadLetter: 0,
            activeCapped: false,
            deadLetterCapped: false,
            error: error instanceof Error ? error.message : 'Unable to count messages',
          };
        }
      }),
    );
  }

  async sendMessage(target: EntityTarget, message: OutgoingMessage): Promise<string> {
    await this.findEntity(target);
    if (typeof message.body !== 'string') {
      throw new BadRequestException('body must be the message text');
    }
    const messageId = message.messageId?.trim() || randomUUID();
    // Sender cacheado por entidad en el pool AMQP (no se abre ni se cierra un link por envío).
    await this.hot.pool.withSender(target.entityName, (sender) =>
      sender.sendMessages({
        // Bytes UTF-8 en la sección "data", igual que los publicadores Java del flujo.
        body: Buffer.from(message.body, 'utf8'),
        contentType: message.contentType?.trim() || 'application/json',
        messageId,
        correlationId: message.correlationId?.trim() || undefined,
        sessionId: message.sessionId?.trim() || undefined,
        subject: message.subject?.trim() || undefined,
        applicationProperties: message.applicationProperties,
      }),
    );
    return messageId;
  }

  /**
   * Modo "Receive & Delete": recibe y elimina hasta maxMessages (los más antiguos primero) y los
   * devuelve. Con sesiones, recorre las sesiones disponibles.
   */
  async receiveAndDelete(target: EntityTarget, subQueue: SubQueue, maxMessages: number, maxWaitMs: number): Promise<EventMessage[]> {
    const requiresSession = await this.requiresSession(target);
    const received: ServiceBusReceivedMessage[] = [];
    const take = async (receiver: ServiceBusReceiver) => {
      while (received.length < maxMessages) {
        const batch = await receiver.receiveMessages(maxMessages - received.length, { maxWaitTimeInMs: maxWaitMs });
        if (batch.length === 0) break;
        received.push(...batch);
      }
    };
    if (requiresSession && subQueue === 'active') {
      await this.withSessions(target, 'receiveAndDelete', take);
    } else {
      const receiver = this.createReceiver(this.sb, target, subQueue, 'receiveAndDelete');
      try {
        await take(receiver);
      } finally {
        await receiver.close();
      }
    }
    return received.map(toEventMessage);
  }

  async purge(target: EntityTarget, subQueue: SubQueue): Promise<number> {
    const requiresSession = await this.requiresSession(target);
    if (requiresSession && subQueue === 'active') {
      let removed = 0;
      await this.withSessions(target, 'receiveAndDelete', async (receiver) => {
        removed += await this.drain(receiver, PURGE_CAP - removed);
      });
      return removed;
    }
    const receiver = this.createReceiver(this.sb, target, subQueue, 'receiveAndDelete');
    try {
      return await this.drain(receiver, PURGE_CAP);
    } finally {
      await receiver.close();
    }
  }

  /**
   * Borra un mensaje concreto. Service Bus no permite completar por número de secuencia, así
   * que se reciben mensajes en peekLock hasta dar con él. Los que estaban delante se retienen
   * bloqueados durante el barrido y al final se liberan (abandon), lo que les suma 1 a
   * DeliveryCount.
   */
  async deleteMessage(
    target: EntityTarget,
    subQueue: SubQueue,
    sequenceNumber: string,
    sessionId?: string,
  ): Promise<{ deleted: boolean; scanned: number }> {
    const requiresSession = await this.requiresSession(target);
    let receiver: ServiceBusReceiver;
    if (requiresSession && subQueue === 'active') {
      if (!sessionId) throw new BadRequestException('sessionId is required for session-enabled entities');
      receiver = await this.acceptSession(this.sb, target, sessionId);
    } else {
      receiver = this.createReceiver(this.sb, target, subQueue, 'peekLock');
    }

    const held: ServiceBusReceivedMessage[] = [];
    let scanned = 0;
    let deleted = false;
    try {
      while (!deleted && scanned < DELETE_SCAN_CAP) {
        const batch = await receiver.receiveMessages(50, { maxWaitTimeInMs: 1500 });
        if (batch.length === 0) break;
        for (const message of batch) {
          scanned += 1;
          if (!deleted && String(message.sequenceNumber) === sequenceNumber) {
            await receiver.completeMessage(message);
            deleted = true;
          } else {
            held.push(message);
          }
        }
      }
    } finally {
      await Promise.allSettled(held.map((message) => receiver.abandonMessage(message)));
      await receiver.close();
    }
    return { deleted, scanned };
  }

  private async drain(receiver: ServiceBusReceiver, cap: number): Promise<number> {
    let removed = 0;
    while (removed < cap) {
      const batch = await receiver.receiveMessages(Math.min(100, cap - removed), { maxWaitTimeInMs: 1000 });
      if (batch.length === 0) break;
      removed += batch.length;
    }
    return removed;
  }

  /** Peek completo con el receiver cacheado del pool para ese destino y subqueue. */
  private peekPooled(target: EntityTarget, subQueue: SubQueue): Promise<ServiceBusReceivedMessage[]> {
    return this.hot.pool.withPeekReceiver(target, subQueue, (receiver) => this.peekAll(receiver));
  }

  private async peekAll(receiver: ServiceBusReceiver): Promise<ServiceBusReceivedMessage[]> {
    const messages: ServiceBusReceivedMessage[] = [];
    // El emulador guarda el cursor de peek en el servidor y lo comparte entre receivers: sin
    // fromSequenceNumber explícito, cada peek continúa donde terminó el anterior (de cualquier
    // cliente) y los mensajes ya vistos "desaparecen". Por eso se pagina siempre desde 0.
    let from = Long.ZERO;
    while (messages.length < this.settings.countCap) {
      const page = await receiver.peekMessages(
        Math.min(PEEK_PAGE, this.settings.countCap - messages.length),
        { fromSequenceNumber: from },
      );
      if (page.length === 0) break;
      messages.push(...page);
      const last = page[page.length - 1].sequenceNumber;
      if (last === undefined) break;
      from = Long.fromValue(last).add(1);
    }
    return messages;
  }

  private async peekAllSessions(target: EntityTarget): Promise<ServiceBusReceivedMessage[]> {
    const messages: ServiceBusReceivedMessage[] = [];
    await this.withSessions(target, 'peekLock', async (receiver) => {
      if (messages.length < this.settings.countCap) messages.push(...(await this.peekAll(receiver)));
    });
    return messages.slice(0, this.settings.countCap);
  }

  /**
   * Recorre las sesiones con mensajes. Cada sesión aceptada queda bloqueada hasta el final para
   * que acceptNextSession entregue la siguiente. Usa un cliente propio: si una aceptación se
   * queda colgada (el emulador ignora abortSignal), cerrar el cliente libera el enlace.
   */
  private withSessions(
    target: EntityTarget,
    receiveMode: 'peekLock' | 'receiveAndDelete',
    visit: (receiver: ServiceBusSessionReceiver) => Promise<void>,
  ): Promise<void> {
    // Serializa por destino: si /stats y el peek en vivo recorren a la vez las sesiones de la
    // misma suscripción, el que llega segundo no obtiene ninguna sesión y cuenta 0.
    const key = `${target.entityType}:${target.entityName}:${target.subscriptionName ?? ''}`;
    const run = (this.sessionLocks.get(key) ?? Promise.resolve()).then(() =>
      this.visitSessions(target, receiveMode, visit),
    );
    const settled = run.catch(() => undefined);
    this.sessionLocks.set(key, settled);
    void settled.then(() => {
      if (this.sessionLocks.get(key) === settled) this.sessionLocks.delete(key);
    });
    return run;
  }

  private async visitSessions(
    target: EntityTarget,
    receiveMode: 'peekLock' | 'receiveAndDelete',
    visit: (receiver: ServiceBusSessionReceiver) => Promise<void>,
  ): Promise<void> {
    const client = new ServiceBusClient(this.settings.connectionString);
    const receivers: ServiceBusSessionReceiver[] = [];
    try {
      for (let index = 0; index < MAX_SESSIONS; index += 1) {
        const receiver = await this.acceptNextSession(client, target, receiveMode);
        if (!receiver) break;
        receivers.push(receiver);
        await visit(receiver);
      }
    } finally {
      await Promise.allSettled(receivers.map((receiver) => receiver.close()));
      await client.close().catch(() => undefined);
    }
  }

  private acceptNextSession(
    client: ServiceBusClient,
    target: EntityTarget,
    receiveMode: 'peekLock' | 'receiveAndDelete',
  ): Promise<ServiceBusSessionReceiver | null> {
    const accept = (
      target.entityType === 'topic'
        ? client.acceptNextSession(target.entityName, target.subscriptionName!, { receiveMode })
        : client.acceptNextSession(target.entityName, { receiveMode })
    ).catch(() => null);
    const timeout = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), this.settings.sessionTimeoutMs).unref(),
    );
    return Promise.race([accept, timeout]);
  }

  private acceptSession(
    client: ServiceBusClient,
    target: EntityTarget,
    sessionId: string,
  ): Promise<ServiceBusSessionReceiver> {
    return target.entityType === 'topic'
      ? client.acceptSession(target.entityName, target.subscriptionName!, sessionId)
      : client.acceptSession(target.entityName, sessionId);
  }

  private createReceiver(
    client: ServiceBusClient,
    target: EntityTarget,
    subQueue: SubQueue,
    receiveMode: 'peekLock' | 'receiveAndDelete',
  ): ServiceBusReceiver {
    const options = {
      receiveMode,
      ...(subQueue === 'deadLetter' ? { subQueueType: 'deadLetter' as const } : {}),
    };
    return target.entityType === 'topic'
      ? client.createReceiver(target.entityName, target.subscriptionName!, options)
      : client.createReceiver(target.entityName, options);
  }

  private async requiresSession(target: EntityTarget): Promise<boolean> {
    const entity = await this.findEntity(target, true);
    if (entity.type === 'queue') return entity.requiresSession;
    return entity.subscriptions.find((sub) => sub.name === target.subscriptionName)?.requiresSession ?? false;
  }

  private async findEntity(target: EntityTarget, requireSubscription = false): Promise<ServiceBusEntity> {
    if (target?.entityType !== 'queue' && target?.entityType !== 'topic') {
      throw new BadRequestException('entityType must be "queue" or "topic"');
    }
    const entity = (await this.listEntities()).find(
      (candidate) => candidate.name === target.entityName && candidate.type === target.entityType,
    );
    if (!entity) {
      throw new NotFoundException(`Service Bus ${target.entityType} was not found`);
    }
    if (
      requireSubscription &&
      target.entityType === 'topic' &&
      !entity.subscriptions.some((subscription) => subscription.name === target.subscriptionName)
    ) {
      throw new BadRequestException('A configured subscription is required for this topic');
    }
    return entity;
  }

  private mapEntity(value: unknown, type: ServiceBusEntityType): ServiceBusEntity {
    const entity = value as ConfiguredEntity;
    if (typeof entity?.Name !== 'string' || entity.Name.length === 0) {
      throw new Error(`Invalid ${type} entry in Service Bus config`);
    }
    const subscriptions = Array.isArray(entity.Subscriptions)
      ? entity.Subscriptions.map((subscription) => {
          const sub = subscription as ConfiguredEntity;
          if (typeof sub.Name !== 'string' || sub.Name.length === 0) {
            throw new Error(`Invalid subscription for topic ${String(entity.Name)}`);
          }
          return {
            name: sub.Name,
            requiresSession: sub.Properties?.RequiresSession === true,
            maxDeliveryCount:
              typeof sub.Properties?.MaxDeliveryCount === 'number' ? sub.Properties.MaxDeliveryCount : undefined,
          };
        })
      : [];
    return {
      name: entity.Name,
      type,
      requiresSession: entity.Properties?.RequiresSession === true,
      duplicateDetectionWindow:
        entity.Properties?.RequiresDuplicateDetection === true &&
        typeof entity.Properties.DuplicateDetectionHistoryTimeWindow === 'string'
          ? entity.Properties.DuplicateDetectionHistoryTimeWindow
          : undefined,
      subscriptions,
    };
  }

  private async readConfig(): Promise<{
    UserConfig?: { Namespaces?: Record<string, unknown>[] };
  }> {
    const contents = await readFile(this.settings.configPath, 'utf8');
    return JSON.parse(contents);
  }
}
