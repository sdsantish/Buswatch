import type { TelemetryItem } from './envelope.js';

/** Label for telemetry whose sender can't be identified. */
export const ANONYMOUS_SOURCE = 'anonymous';

/** Max length of a sender name taken from an ingestion path. */
const MAX_SENDER = 128;

/**
 * Role names that don't identify anyone: OpenTelemetry's default service.name ("unknown_service",
 * "unknown_service:java"), also behind a namespace ("[ns]/unknown_service:java").
 */
export function isMeaningfulRole(role: string | undefined): role is string {
  if (!role?.trim()) return false;
  return !/^(\[[^\]]*\]\/)?unknown_service(:.*)?$/i.test(role.trim());
}

/** Sender name from the :app segment of a per-app ingestion route, or undefined when it's unusable. */
export function senderFromPath(value: string | undefined): string | undefined {
  if (!value) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(value).trim();
  } catch {
    return undefined;
  }
  return decoded && decoded.length <= MAX_SENDER && !/[\u0000-\u001f]/.test(decoded) ? decoded : undefined;
}

/**
 * Who sent each item:
 * 1. the app Buswatch gave its own ingestion endpoint to (Functions and Container Apps it runs);
 * 2. otherwise the cloud role / service.name the SDK reported, unless it's a default placeholder;
 * 3. otherwise "anonymous".
 * normalizeEnvelope() already applies 2 and 3; this applies 1 when the route names the sender.
 */
export function attributeSource(items: TelemetryItem[], sender?: string): TelemetryItem[] {
  if (!sender) return items;
  for (const item of items) {
    item.source = sender;
    item.sourceFrom = 'endpoint';
  }
  return items;
}
