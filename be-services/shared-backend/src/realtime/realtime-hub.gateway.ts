import { Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
  type OnGatewayInit,
} from '@nestjs/websockets';
import { createAdapter } from '@socket.io/redis-adapter';
import { createClient } from 'redis';
import type { Server, Socket } from 'socket.io';
import { corsOptions } from '../http/cors.js';
import { RealtimeService } from './realtime.service.js';
import { ROOMS, isRoom } from './rooms.js';

/**
 * WebSocket Hub: un solo servidor Socket.IO por proceso, organizado en salas por módulo.
 * Los clientes se unen con "room:join" al montar su módulo y salen con "room:leave".
 */
@WebSocketGateway({ cors: corsOptions })
export class RealtimeHubGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger('RealtimeHub');

  @WebSocketServer()
  server!: Server;

  constructor(private readonly realtime: RealtimeService) {}

  afterInit(server: Server): void {
    this.realtime.attach(server);
    this.logger.log(`Hub ready · rooms: ${ROOMS.join(', ')}`);
    void this.shareThroughRedis(server);
  }

  /**
   * Despliegue dividido (docker-compose.split.yml): cada svc-* tiene su propio servidor Socket.IO y el
   * navegador abre un solo socket. Con REDIS_URL, el adaptador de Redis reparte cada emit(room, …) a los
   * sockets de todos los procesos, así los eventos de cualquier servicio llegan a quien esté en la sala.
   * Es topología de despliegue (no se cambia en caliente), por eso no va en un HotConfigService.
   */
  private async shareThroughRedis(server: Server): Promise<void> {
    const url = process.env.REDIS_URL;
    if (!url) return;
    try {
      const pub = createClient({ url });
      const sub = pub.duplicate();
      pub.on('error', (error: Error) => this.logger.warn(`Redis: ${error.message}`));
      sub.on('error', (error: Error) => this.logger.warn(`Redis: ${error.message}`));
      await Promise.all([pub.connect(), sub.connect()]);
      server.adapter(createAdapter(pub, sub));
      this.logger.log(`Hub shared through Redis (${new URL(url).host})`);
    } catch (error) {
      this.logger.error(`Could not connect the Redis adapter (${url}): ${(error as Error).message}. Events stay local to this process.`);
    }
  }

  handleConnection(client: Socket): void {
    client.emit('hub:welcome', { socketId: client.id, rooms: ROOMS });
  }

  @SubscribeMessage('room:join')
  async join(@ConnectedSocket() client: Socket, @MessageBody() room: unknown) {
    if (!isRoom(room)) return { ok: false, error: `Unknown room "${String(room)}". Rooms: ${ROOMS.join(', ')}` };
    await client.join(room);
    return { ok: true, room, members: await this.realtime.members(room) };
  }

  @SubscribeMessage('room:leave')
  async leave(@ConnectedSocket() client: Socket, @MessageBody() room: unknown) {
    if (!isRoom(room)) return { ok: false, error: `Unknown room "${String(room)}"` };
    await client.leave(room);
    return { ok: true, room };
  }
}
