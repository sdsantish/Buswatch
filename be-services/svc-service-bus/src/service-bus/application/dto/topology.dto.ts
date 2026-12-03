import { IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

/** Nombres de Service Bus: letras, dígitos, ".", "-", "_" (y "/" en colas y topics), empezando por letra o dígito. */
const ENTITY_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,259}$/;
const SUBSCRIPTION_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/;
/** Duración ISO-8601 (PT30S, PT5M, P1D…). */
const DURATION = /^P(?!$)(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/;
const DURATION_MESSAGE = 'must be an ISO-8601 duration such as PT30S, PT5M or P1D';

export class CreateQueueDto {
  @IsString()
  @Matches(ENTITY_NAME, { message: 'name may contain letters, digits, ".", "-", "_" and "/"' })
  name!: string;

  @IsOptional()
  @IsBoolean()
  requiresSession?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2000)
  maxDeliveryCount?: number;

  @IsOptional()
  @Matches(DURATION, { message: `lockDuration ${DURATION_MESSAGE}` })
  lockDuration?: string;

  @IsOptional()
  @Matches(DURATION, { message: `defaultMessageTimeToLive ${DURATION_MESSAGE}` })
  defaultMessageTimeToLive?: string;

  @IsOptional()
  @IsBoolean()
  requiresDuplicateDetection?: boolean;

  @IsOptional()
  @Matches(DURATION, { message: `duplicateDetectionHistoryTimeWindow ${DURATION_MESSAGE}` })
  duplicateDetectionHistoryTimeWindow?: string;

  @IsOptional()
  @IsBoolean()
  deadLetteringOnMessageExpiration?: boolean;
}

export class CreateTopicDto {
  @IsString()
  @Matches(ENTITY_NAME, { message: 'name may contain letters, digits, ".", "-", "_" and "/"' })
  name!: string;

  @IsOptional()
  @Matches(DURATION, { message: `defaultMessageTimeToLive ${DURATION_MESSAGE}` })
  defaultMessageTimeToLive?: string;

  @IsOptional()
  @IsBoolean()
  requiresDuplicateDetection?: boolean;

  @IsOptional()
  @Matches(DURATION, { message: `duplicateDetectionHistoryTimeWindow ${DURATION_MESSAGE}` })
  duplicateDetectionHistoryTimeWindow?: string;
}

export class CreateSubscriptionDto {
  @IsString()
  @Matches(SUBSCRIPTION_NAME, { message: 'name may contain letters, digits, ".", "-" and "_" (50 characters max)' })
  name!: string;

  @IsOptional()
  @IsBoolean()
  requiresSession?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2000)
  maxDeliveryCount?: number;

  @IsOptional()
  @Matches(DURATION, { message: `lockDuration ${DURATION_MESSAGE}` })
  lockDuration?: string;

  @IsOptional()
  @Matches(DURATION, { message: `defaultMessageTimeToLive ${DURATION_MESSAGE}` })
  defaultMessageTimeToLive?: string;

  @IsOptional()
  @IsBoolean()
  deadLetteringOnMessageExpiration?: boolean;

  /** Filtro SQL de la regla $Default, p. ej. eventType = 'payment.settled'. */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  sqlFilter?: string;
}
