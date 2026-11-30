import { Inject, Injectable } from '@nestjs/common';
import type { EntityTarget, PeekResult, SubQueue } from '../../domain/entities/event-message.entity.js';
import type { EventRepository } from '../../domain/repositories/event-repository.interface.js';
import { EVENT_REPOSITORY } from '../../infrastructure/config/tokens.js';

@Injectable()
export class StreamActiveMessagesUseCase {
  constructor(
    @Inject(EVENT_REPOSITORY)
    private readonly eventRepository: EventRepository,
  ) {}

  execute(target: EntityTarget, subQueue: SubQueue = 'active', maxMessages = 100): Promise<PeekResult> {
    return this.eventRepository.peekMessages(target, subQueue, maxMessages);
  }
}
