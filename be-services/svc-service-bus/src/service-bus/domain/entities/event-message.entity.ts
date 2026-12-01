export type ServiceBusEntityType = 'queue' | 'topic';
export type SubQueue = 'active' | 'deadLetter';

export interface ServiceBusSubscription {
  name: string;
  requiresSession: boolean;
  maxDeliveryCount?: number;
}

export interface ServiceBusEntity {
  name: string;
  type: ServiceBusEntityType;
  /** Ventana ISO-8601 de detección de duplicados, si la entidad la tiene activa. */
  duplicateDetectionWindow?: string;
  /** Solo en colas: si la cola exige SessionId. */
  requiresSession: boolean;
  /** Solo en colas. */
  maxDeliveryCount?: number;
  subscriptions: ServiceBusSubscription[];
}

export interface EventMessage {
  messageId: string;
  /** Cuerpo decodificado: objeto si era JSON, texto si no. */
  body: unknown;
  /** 'json' si el cuerpo se pudo interpretar como JSON; 'text' o 'binary' en otro caso. */
  bodyKind: 'json' | 'text' | 'binary';
  contentType?: string;
  subject?: string;
  correlationId?: string;
  sessionId?: string;
  enqueuedTimeUtc?: string;
  sequenceNumber?: string;
  deliveryCount?: number;
  deadLetterReason?: string;
  deadLetterErrorDescription?: string;
  applicationProperties?: Record<string, unknown>;
}

export interface EntityTarget {
  entityType: ServiceBusEntityType;
  entityName: string;
  subscriptionName?: string;
}

export interface PeekResult {
  /** Los más recientes primero, como mucho `maxMessages`. */
  messages: EventMessage[];
  /** Mensajes contados en el subqueue (hasta `countCap`). */
  total: number;
  /** true si el conteo llegó al tope y el total real puede ser mayor. */
  capped: boolean;
}

export interface SubQueueCounts {
  active: number | null;
  deadLetter: number;
  activeCapped: boolean;
  deadLetterCapped: boolean;
}

export interface EntityStats extends EntityTarget, SubQueueCounts {
  error?: string;
}

export interface OutgoingMessage {
  /** Texto del cuerpo, tal como se escribió en el editor. */
  body: string;
  contentType?: string;
  messageId?: string;
  correlationId?: string;
  sessionId?: string;
  subject?: string;
  applicationProperties?: Record<string, string | number | boolean>;
}
