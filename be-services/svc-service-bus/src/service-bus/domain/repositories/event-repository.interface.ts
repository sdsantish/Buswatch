import type {
  EntityStats,
  EntityTarget,
  OutgoingMessage,
  PeekResult,
  ServiceBusEntity,
  SubQueue,
} from '../entities/event-message.entity.js';

export interface EventRepository {
  listEntities(): Promise<ServiceBusEntity[]>;
  peekMessages(target: EntityTarget, subQueue: SubQueue, maxMessages: number): Promise<PeekResult>;
  stats(): Promise<EntityStats[]>;
  sendMessage(target: EntityTarget, message: OutgoingMessage): Promise<string>;
  purge(target: EntityTarget, subQueue: SubQueue): Promise<number>;
  deleteMessage(
    target: EntityTarget,
    subQueue: SubQueue,
    sequenceNumber: string,
    sessionId?: string,
  ): Promise<{ deleted: boolean; scanned: number }>;
}
