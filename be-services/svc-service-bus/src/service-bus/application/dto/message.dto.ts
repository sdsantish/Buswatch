import { IsIn, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import type { ServiceBusEntityType, SubQueue } from '../../domain/entities/event-message.entity.js';

const ENTITY_TYPES: ServiceBusEntityType[] = ['queue', 'topic'];
const SUB_QUEUES: SubQueue[] = ['active', 'deadLetter'];

export class EntityTargetDto {
  @IsIn(ENTITY_TYPES)
  entityType!: ServiceBusEntityType;

  @IsString()
  @IsNotEmpty()
  entityName!: string;

  /**
   * Para leer de un topic (peek, purge, delete) es obligatoria y el consumer la comprueba contra
   * config.json; para enviar a un topic no se usa.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  subscriptionName?: string;
}

export class PeekMessagesDto extends EntityTargetDto {
  @IsOptional()
  @IsIn(SUB_QUEUES)
  subQueue?: SubQueue;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(250)
  maxMessages?: number;
}

export class SendMessageDto extends EntityTargetDto {
  /** Texto del cuerpo tal cual se escribió en el editor. */
  @IsString()
  @MaxLength(256 * 1024)
  body!: string;

  @IsOptional() @IsString() @MaxLength(256) contentType?: string;
  @IsOptional() @IsString() @MaxLength(128) messageId?: string;
  @IsOptional() @IsString() @MaxLength(128) correlationId?: string;
  @IsOptional() @IsString() @MaxLength(128) sessionId?: string;
  @IsOptional() @IsString() @MaxLength(256) subject?: string;

  /** Valores string, number o boolean (lo comprueba el controller). */
  @IsOptional()
  @IsObject()
  applicationProperties?: Record<string, unknown>;
}

export class PurgeDto extends EntityTargetDto {
  @IsOptional()
  @IsIn(SUB_QUEUES)
  subQueue?: SubQueue;
}

export class ReceiveMessagesDto extends EntityTargetDto {
  @IsOptional()
  @IsIn(SUB_QUEUES)
  subQueue?: SubQueue;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  maxMessages?: number;

  /** Espera máxima por lote antes de devolver lo recibido. */
  @IsOptional()
  @IsInt()
  @Min(200)
  @Max(10_000)
  maxWaitMs?: number;
}

export class DeleteMessageDto extends EntityTargetDto {
  @IsOptional()
  @IsIn(SUB_QUEUES)
  subQueue?: SubQueue;

  @IsString()
  @Matches(/^\d+$/, { message: 'sequenceNumber must be a numeric string' })
  sequenceNumber!: string;

  @IsOptional()
  @IsString()
  sessionId?: string;
}
