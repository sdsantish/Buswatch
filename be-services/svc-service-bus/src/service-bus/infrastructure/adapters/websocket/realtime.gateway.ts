import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  type OnGatewayDisconnect,
} from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { corsOptions } from '@buswatch/shared-backend';
import type { EntityTarget, PeekResult, SubQueue } from '../../../domain/entities/event-message.entity.js';
import { StreamActiveMessagesUseCase } from '../../../application/use-cases/stream-active-messages.use-case.js';
import { ServiceBusConfigService } from '../../config/service-bus.config.js';

interface WatchRequest {
  target: EntityTarget;
  subQueue?: SubQueue;
  maxMessages?: number;
  /** Eco del cliente para descartar respuestas de una suscripción anterior. */
  key: string;
}

interface WatchState {
  generation: number;
  timer?: ReturnType<typeof setTimeout>;
  /** Firma del último snapshot enviado (total + secuencias visibles). */
  signature?: string;
  maxSeq: bigint;
  /** false hasta el primer envío: ese snapshot es la línea base y no cuenta como "nuevos". */
  baselined: boolean;
}

function signatureOf(result: PeekResult): string {
  return `${result.total}|${result.messages.map((message) => `${message.sequenceNumber}:${message.deliveryCount ?? 0}`).join(',')}`;
}

/**
 * Live tail de la sala "sb". Cada socket observa un destino; el servidor hace peek con el
 * intervalo de la configuración en caliente (livePollMs) y:
 *   - sb:messages  solo cuando el contenido cambió, con las secuencias nuevas desde el envío anterior;
 *   - sb:tick      si no cambió nada (mantiene vivo el "hace N s" del cliente sin reenviar la lista).
 * Comparte el servidor Socket.IO del Hub (mismo puerto y namespace).
 */
@WebSocketGateway({ cors: corsOptions })
export class ServiceBusRealtimeGateway implements OnGatewayDisconnect {
  private readonly watchers = new Map<string, WatchState>();

  constructor(
    private readonly streamMessages: StreamActiveMessagesUseCase,
    private readonly hot: ServiceBusConfigService,
  ) {}

  handleDisconnect(client: Socket): void {
    this.stop(client.id);
    this.watchers.delete(client.id);
  }

  @SubscribeMessage('sb:watch')
  async watch(@ConnectedSocket() client: Socket, @MessageBody() request: WatchRequest) {
    await client.join('sb');
    this.stop(client.id);
    const state: WatchState = { generation: (this.watchers.get(client.id)?.generation ?? 0) + 1, maxSeq: 0n, baselined: false };
    this.watchers.set(client.id, state);
    void this.poll(client, request, state.generation);
    return { ok: true, key: request.key, intervalMs: this.hot.config.livePollMs };
  }

  @SubscribeMessage('sb:unwatch')
  unwatch(@ConnectedSocket() client: Socket) {
    this.stop(client.id);
    const state = this.watchers.get(client.id);
    if (state) state.generation += 1;
    return { ok: true };
  }

  private current(clientId: string, generation: number): WatchState | undefined {
    const state = this.watchers.get(clientId);
    return state?.generation === generation ? state : undefined;
  }

  private async poll(client: Socket, request: WatchRequest, generation: number): Promise<void> {
    if (!client.connected || !this.current(client.id, generation)) return;
    try {
      const result = await this.streamMessages.execute(request.target, request.subQueue ?? 'active', request.maxMessages ?? 100);
      const state = this.current(client.id, generation);
      if (!state) return;
      const fetchedAt = new Date().toISOString();
      const signature = signatureOf(result);
      if (signature !== state.signature) {
        const seqs = result.messages.map((message) => BigInt(message.sequenceNumber ?? '0'));
        const maxSeq = seqs.reduce((max, seq) => (seq > max ? seq : max), 0n);
        const newSequenceNumbers = state.baselined ? seqs.filter((seq) => seq > state.maxSeq).map(String) : [];
        state.baselined = true;
        state.signature = signature;
        state.maxSeq = maxSeq > state.maxSeq ? maxSeq : state.maxSeq;
        client.emit('sb:messages', { key: request.key, fetchedAt, newSequenceNumbers, ...result });
      } else {
        client.emit('sb:tick', { key: request.key, fetchedAt, total: result.total });
      }
    } catch (error) {
      if (!this.current(client.id, generation)) return;
      client.emit('sb:stream-error', { key: request.key, message: error instanceof Error ? error.message : 'Unable to stream messages' });
    }
    const state = this.current(client.id, generation);
    if (client.connected && state) {
      state.timer = setTimeout(() => void this.poll(client, request, generation), this.hot.config.livePollMs);
    }
  }

  private stop(clientId: string): void {
    const state = this.watchers.get(clientId);
    if (state?.timer) clearTimeout(state.timer);
    if (state) {
      state.timer = undefined;
      state.signature = undefined;
    }
  }
}
