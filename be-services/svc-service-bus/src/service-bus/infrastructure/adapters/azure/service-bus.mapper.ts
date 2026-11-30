import type { ServiceBusReceivedMessage } from '@azure/service-bus';
import type { EventMessage } from '../../../domain/entities/event-message.entity.js';

/**
 * Normaliza el cuerpo: los publicadores Java (Quarkus, Functions) envían bytes UTF-8 en la
 * sección "data" de AMQP, que el SDK entrega como Buffer. Se decodifica y, si es JSON, se parsea.
 */
function decodeBody(raw: unknown): Pick<EventMessage, 'body' | 'bodyKind'> {
  if (raw instanceof Uint8Array) {
    const text = Buffer.from(raw).toString('utf8');
    if (text.includes('�')) {
      return { body: Buffer.from(raw).toString('base64'), bodyKind: 'binary' };
    }
    return parseText(text);
  }
  if (typeof raw === 'string') return parseText(raw);
  if (raw === undefined || raw === null) return { body: null, bodyKind: 'json' };
  return { body: raw, bodyKind: 'json' };
}

function parseText(text: string): Pick<EventMessage, 'body' | 'bodyKind'> {
  try {
    return { body: JSON.parse(text), bodyKind: 'json' };
  } catch {
    return { body: text, bodyKind: 'text' };
  }
}

function idToString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (Buffer.isBuffer(value)) return value.toString('base64');
  return String(value);
}

export function toEventMessage(message: ServiceBusReceivedMessage): EventMessage {
  return {
    messageId: idToString(message.messageId) ?? String(message.sequenceNumber ?? 'unknown'),
    ...decodeBody(message.body),
    contentType: message.contentType,
    subject: message.subject,
    correlationId: idToString(message.correlationId),
    sessionId: message.sessionId,
    enqueuedTimeUtc: message.enqueuedTimeUtc?.toISOString(),
    sequenceNumber:
      message.sequenceNumber === undefined ? undefined : String(message.sequenceNumber),
    deliveryCount: message.deliveryCount,
    deadLetterReason: message.deadLetterReason,
    deadLetterErrorDescription: message.deadLetterErrorDescription,
    applicationProperties: message.applicationProperties as Record<string, unknown> | undefined,
  };
}
