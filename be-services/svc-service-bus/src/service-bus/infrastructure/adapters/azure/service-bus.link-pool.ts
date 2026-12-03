import { Logger } from '@nestjs/common';
import { ServiceBusClient, type ServiceBusReceiver, type ServiceBusSender } from '@azure/service-bus';
import type { EntityTarget, SubQueue } from '../../../domain/entities/event-message.entity.js';

/**
 * Pool AMQP sobre un ServiceBusClient: un sender por entidad y un receiver de peek por destino y
 * subqueue, reutilizados entre peticiones y entre los ticks del live tail. Los receivers de peek
 * son seguros de compartir porque cada peek lleva fromSequenceNumber explícito. Receive & delete,
 * purge y sesiones siguen usando links efímeros (bloquean o consumen).
 */
export class ServiceBusLinkPool {
  private readonly logger = new Logger(ServiceBusLinkPool.name);
  readonly client: ServiceBusClient;
  private readonly senders = new Map<string, ServiceBusSender>();
  private readonly peekReceivers = new Map<string, ServiceBusReceiver>();
  private closed = false;

  constructor(connectionString: string) {
    this.client = new ServiceBusClient(connectionString);
  }

  get stats() {
    return { senders: this.senders.size, peekReceivers: this.peekReceivers.size };
  }

  /** Ejecuta con el sender cacheado de la entidad; si el link falla, lo descarta para recrearlo. */
  async withSender<T>(entityName: string, run: (sender: ServiceBusSender) => Promise<T>): Promise<T> {
    let sender = this.senders.get(entityName);
    if (!sender || sender.isClosed) {
      sender = this.client.createSender(entityName);
      this.senders.set(entityName, sender);
    }
    try {
      return await run(sender);
    } catch (error) {
      this.evict(this.senders, entityName);
      throw error;
    }
  }

  async withPeekReceiver<T>(target: EntityTarget, subQueue: SubQueue, run: (receiver: ServiceBusReceiver) => Promise<T>): Promise<T> {
    const key = `${target.entityType}:${target.entityName}:${target.subscriptionName ?? ''}:${subQueue}`;
    let receiver = this.peekReceivers.get(key);
    if (!receiver || receiver.isClosed) {
      const options = { receiveMode: 'peekLock' as const, ...(subQueue === 'deadLetter' ? { subQueueType: 'deadLetter' as const } : {}) };
      receiver =
        target.entityType === 'topic'
          ? this.client.createReceiver(target.entityName, target.subscriptionName!, options)
          : this.client.createReceiver(target.entityName, options);
      this.peekReceivers.set(key, receiver);
    }
    try {
      return await run(receiver);
    } catch (error) {
      this.evict(this.peekReceivers, key);
      throw error;
    }
  }

  /** Cierra los links de una entidad borrada (o solo los de una suscripción). */
  forget(entityName: string, subscriptionName?: string): void {
    if (!subscriptionName) this.evict(this.senders, entityName);
    for (const key of [...this.peekReceivers.keys()]) {
      const [, name, subscription] = key.split(':');
      if (name === entityName && (!subscriptionName || subscription === subscriptionName)) this.evict(this.peekReceivers, key);
    }
  }

  private evict(map: Map<string, ServiceBusSender | ServiceBusReceiver>, key: string): void {
    const link = map.get(key);
    map.delete(key);
    void link?.close().catch(() => undefined);
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const links = [...this.senders.values(), ...this.peekReceivers.values()];
    this.senders.clear();
    this.peekReceivers.clear();
    await Promise.allSettled(links.map((link) => link.close()));
    await this.client.close().catch((error: unknown) => this.logger.warn(`Closing client: ${String(error)}`));
  }
}
