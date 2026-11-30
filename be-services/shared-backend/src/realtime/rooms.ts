/** Salas del WebSocket Hub: una por módulo de Buswatch. */
export const ROOMS = ['sb', 'storage', 'functions', 'telemetry', 'gateway', 'vault', 'postgres', 'sandbox', 'infra'] as const;

export type Room = (typeof ROOMS)[number];

export function isRoom(value: unknown): value is Room {
  return typeof value === 'string' && (ROOMS as readonly string[]).includes(value);
}
