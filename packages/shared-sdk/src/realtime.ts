import { useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { RemoteId } from './types'

/** Salas del WebSocket Hub del api-gateway (una por módulo). */
export type RealtimeRoom = 'sb' | 'storage' | 'functions' | 'telemetry' | 'gateway' | 'vault' | 'postgres' | 'sandbox' | 'infra' | 'container-apps'

export const ROOM_BY_MODULE: Record<RemoteId, RealtimeRoom> = {
  'service-bus': 'sb',
  storage: 'storage',
  functions: 'functions',
  telemetry: 'telemetry',
  gateway: 'gateway',
  vault: 'vault',
  postgres: 'postgres',
  sandbox: 'sandbox',
  infra: 'infra',
  'container-apps': 'container-apps',
}

interface RoomEnvelope {
  room: RealtimeRoom
  at: string
}

/** Eventos que el backend emite (servidor -> cliente). */
export interface RealtimeServerEvents {
  'hub:welcome': { socketId: string; rooms: RealtimeRoom[] }
  'config:reloaded': RoomEnvelope & { module: string; source: 'file' | 'defaults'; updatedAt?: string }
  'infra:ensure': RoomEnvelope & { service: string; phase: 'start' | 'waiting' | 'done'; status?: string; strategy?: string; url?: string }
  'infra:service': RoomEnvelope & { containerName: string; phase: 'pulling' | 'creating' | 'starting' | 'waiting' | 'ready' | 'failed'; detail?: string }
  'infra:pull': RoomEnvelope & { image: string; containerName: string; layer?: string; status?: string; current?: number; total?: number }
  'infra:compose': RoomEnvelope & { phase: 'start' | 'output' | 'done' | 'failed'; command?: string; line?: string; exitCode?: number; error?: string }
  /** Se creó o borró una cola, topic o suscripción (persisted: quedó en el config.json del emulador). */
  'sb:topology': RoomEnvelope & { action: 'created' | 'deleted'; kind: 'queue' | 'topic' | 'subscription'; name: string; topic?: string; persisted: boolean; persistError?: string }
  /** Snapshot del destino observado: solo llega cuando el contenido cambió. */
  'sb:messages': { key: string; fetchedAt: string; messages: unknown[]; total: number; capped: boolean; newSequenceNumbers: string[] }
  /** Latido del live tail cuando no hubo cambios. */
  'sb:tick': { key: string; fetchedAt: string; total: number }
  'sb:stream-error': { key: string; message: string }
  /** Algo cambió en Azurite (subida, borrado, metadata, contenedores). */
  'storage:changed': RoomEnvelope & {
    container: string
    action: 'uploaded' | 'created' | 'deleted' | 'metadata' | 'container-created' | 'container-deleted'
    names: string[]
  }
  /** One request through the Storage RBAC proxy (allowed or denied by role assignment). */
  'storage:proxy': RoomEnvelope & {
    id: string
    at: string
    service: 'blob' | 'queue'
    method: string
    path: string
    principal?: string
    resource: string
    action: string
    decision: 'allowed' | 'denied'
    status: number
    reason?: string
    role?: string
    durationMs: number
  }
  /** Databases module: rows, structure or connections changed (connectionId '' = the list of connections). */
  'postgres:changed': RoomEnvelope & { connectionId: string; database?: string }
  /** Liquibase run output (start, each line, done with the exit code). */
  'postgres:liquibase': RoomEnvelope & {
    runId: string
    connectionId: string
    database: string
    command: string
    phase: 'start' | 'line' | 'done'
    line: string
    stream: 'stdout' | 'stderr'
    status: 'running' | 'succeeded' | 'failed'
    exitCode?: number | null
  }
  /** A Container App changed (deploy, scale, rollback, delete); app '' = environments. */
  'container-apps:changed': RoomEnvelope & { app: string; removed?: boolean }
  /** Progress line of a revision deploy (image, network, start, cleanup, done, failed). */
  'container-apps:deploy': RoomEnvelope & { app: string; revision: string; phase: string; line?: string }
  /** Lines of the replica this socket follows (container-apps:follow); stderr lines start with \u0001. */
  'container-apps:log': { key: string; lines: string[]; ended?: boolean; code?: number }
  /** Acción start/stop/restart sobre un contenedor (DockerOrchestratorService.containerAction). */
  'infra:container': RoomEnvelope & { id: string; name: string; state: string; action: 'start' | 'stop' | 'restart' }
  /** Estado de una Function App local (building, starting, running, crashed, stopped). */
  'functions:app': RoomEnvelope & { app: unknown; removed?: boolean }
  /** Líneas nuevas del log de una Function App local. */
  'functions:log': RoomEnvelope & { appId: string; lines: string[]; reset?: boolean }
  /** Lote recibido en /v2/track, ya normalizado (el tipo vive en mfe-telemetry). */
  'telemetry:items': RoomEnvelope & { items: unknown[] }
  'telemetry:cleared': RoomEnvelope & { removed: number }
  /** Intercambio del APIM local o emisión de token (los tipos viven en mfe-gateway). */
  'gateway:traffic': RoomEnvelope & { entry: unknown }
  'gateway:token': RoomEnvelope & { entry: unknown }
  'gateway:cleared': RoomEnvelope & { kind: 'traffic' | 'tokens' | 'all' }
  /** Intercambio del sandbox (mock entrante o webhook saliente; el tipo vive en mfe-sandbox). */
  'sandbox:traffic': RoomEnvelope & { entry: unknown }
  'sandbox:cleared': RoomEnvelope
  'sandbox:state': RoomEnvelope & { integrations: number; endpoints: number; webhooks: number }
  /** Cambió el contenido de Key Vault / App Configuration local. */
  'vault:changed': RoomEnvelope & { action: string; ids: string[] }
  /** Cambiaron las App Registrations, APIs o Subscription Keys. */
  'gateway:state': RoomEnvelope & { apps: number; apis: number; keys: number }
  /** Cambio de estado del emulador (se publica solo al cambiar). */
  'sb:status': RoomEnvelope & {
    status: 'up' | 'down'
    previous: 'up' | 'down' | null
    latencyMs: number
    detail: string
    endpoint: string
    checkedAt: string
  }
}

/** Mensajes que el cliente envía (cliente -> servidor), con su respuesta (ack). */
export interface RealtimeClientEvents {
  'room:join': [room: RealtimeRoom, ack: { ok: boolean; room?: RealtimeRoom; members?: number; error?: string }]
  'room:leave': [room: RealtimeRoom, ack: { ok: boolean }]
  'sb:watch': [request: { target: unknown; subQueue?: string; maxMessages?: number; key: string }, ack: { ok: boolean; key: string }]
  'sb:unwatch': [request: Record<string, never>, ack: { ok: boolean }]
  'container-apps:follow': [request: { replica: string; tail?: number; key: string }, ack: { ok: boolean; key: string; error?: string }]
  'container-apps:unfollow': [request: Record<string, never>, ack: { ok: boolean }]
}

export type RealtimeEvent = keyof RealtimeServerEvents

declare global {
  interface Window {
    __BUSWATCH_SOCKET__?: RealtimeClient
  }
}

/**
 * Cliente Socket.IO único para toda la página (shell + remotes). Lleva la cuenta de cuántos
 * componentes usan cada sala: se une con el primero, sale con el último y se vuelve a unir
 * automáticamente tras una reconexión.
 */
export class RealtimeClient {
  readonly socket: Socket
  private readonly roomRefs = new Map<RealtimeRoom, number>()

  constructor(url?: string) {
    // Mismo origen: el shell y cada remote hacen proxy de /socket.io al api-gateway.
    this.socket = url ? io(url, { transports: ['websocket', 'polling'] }) : io({ transports: ['websocket', 'polling'] })
    this.socket.on('connect', () => {
      for (const room of this.roomRefs.keys()) this.socket.emit('room:join', room)
    })
  }

  get connected(): boolean {
    return this.socket.connected
  }

  /** Se une a la sala; devuelve la función para salir. */
  join(room: RealtimeRoom): () => void {
    const count = this.roomRefs.get(room) ?? 0
    this.roomRefs.set(room, count + 1)
    if (count === 0 && this.socket.connected) this.socket.emit('room:join', room)
    let left = false
    return () => {
      if (left) return
      left = true
      const remaining = (this.roomRefs.get(room) ?? 1) - 1
      if (remaining <= 0) {
        this.roomRefs.delete(room)
        if (this.socket.connected) this.socket.emit('room:leave', room)
      } else this.roomRefs.set(room, remaining)
    }
  }

  on<E extends RealtimeEvent>(event: E, handler: (payload: RealtimeServerEvents[E]) => void): () => void {
    const listener = handler as (...args: unknown[]) => void
    this.socket.on(event as string, listener)
    return () => {
      this.socket.off(event as string, listener)
    }
  }

  emit<E extends keyof RealtimeClientEvents>(event: E, payload: RealtimeClientEvents[E][0]): void {
    this.socket.emit(event, payload)
  }

  request<E extends keyof RealtimeClientEvents>(event: E, payload: RealtimeClientEvents[E][0]): Promise<RealtimeClientEvents[E][1]> {
    return this.socket.timeout(5000).emitWithAck(event, payload) as Promise<RealtimeClientEvents[E][1]>
  }
}

export function getRealtime(): RealtimeClient {
  window.__BUSWATCH_SOCKET__ ??= new RealtimeClient()
  return window.__BUSWATCH_SOCKET__
}

/** Se une a la sala mientras el componente está montado. */
export function useRoom(room: RealtimeRoom) {
  useEffect(() => getRealtime().join(room), [room])
}

/** Suscribe un handler a un evento del Hub; el handler más reciente siempre es el que se llama. */
export function useRealtimeEvent<E extends RealtimeEvent>(event: E, handler: (payload: RealtimeServerEvents[E]) => void) {
  const ref = useRef(handler)
  ref.current = handler
  useEffect(() => getRealtime().on(event, (payload) => ref.current(payload)), [event])
}

/** Estado de la conexión con el Hub. */
export function useRealtimeStatus(): boolean {
  const client = getRealtime()
  const [connected, setConnected] = useState(client.connected)
  useEffect(() => {
    const onConnect = () => setConnected(true)
    const onDisconnect = () => setConnected(false)
    client.socket.on('connect', onConnect)
    client.socket.on('disconnect', onDisconnect)
    setConnected(client.socket.connected)
    return () => {
      client.socket.off('connect', onConnect)
      client.socket.off('disconnect', onDisconnect)
    }
  }, [client])
  return connected
}
