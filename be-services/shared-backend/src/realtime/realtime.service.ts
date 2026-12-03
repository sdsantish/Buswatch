import { Injectable, Logger } from '@nestjs/common';
import type { Server } from 'socket.io';
import type { Room } from './rooms.js';

/**
 * Punto único para emitir al Hub desde cualquier servicio de dominio. El servidor Socket.IO lo
 * entrega el gateway al inicializarse; antes de eso los eventos se descartan (no hay clientes).
 */
@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private server?: Server;

  attach(server: Server): void {
    this.server = server;
  }

  /** Emite a todos los sockets unidos a la sala. */
  emit(room: Room, event: string, payload: unknown): void {
    this.server?.to(room).emit(event, { room, at: new Date().toISOString(), ...(payload as object) });
  }

  /** Emite a un socket concreto (respuestas de un "watch" por cliente). */
  emitTo(socketId: string, event: string, payload: unknown): void {
    this.server?.to(socketId).emit(event, payload);
  }

  async members(room: Room): Promise<number> {
    if (!this.server) return 0;
    try {
      return (await this.server.in(room).fetchSockets()).length;
    } catch (error) {
      this.logger.warn(`Unable to count members of ${room}: ${String(error)}`);
      return 0;
    }
  }
}
