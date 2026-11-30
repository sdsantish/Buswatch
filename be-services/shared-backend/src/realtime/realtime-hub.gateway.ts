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
