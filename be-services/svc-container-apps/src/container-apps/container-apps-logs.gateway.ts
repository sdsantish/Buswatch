import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, type OnGatewayDisconnect } from '@nestjs/websockets';
import type { ChildProcess } from 'node:child_process';
import type { Socket } from 'socket.io';
import { corsOptions, DockerOrchestratorService } from '@buswatch/shared-backend';

interface Follow {
  child: ChildProcess;
  key: string;
  pending: string[];
  timer?: ReturnType<typeof setTimeout>;
}

const REPLICA = /^[a-z][a-z0-9-]{0,40}--rev\d{3,}-\d+$/;

/**
 * Live console of one replica per socket: `docker logs --follow` streamed as container-apps:log
 * (batched every 150 ms). A new follow replaces the previous one; disconnect stops it.
 */
@WebSocketGateway({ cors: corsOptions })
export class ContainerAppsLogsGateway implements OnGatewayDisconnect {
  private readonly follows = new Map<string, Follow>();

  constructor(private readonly docker: DockerOrchestratorService) {}

  handleDisconnect(client: Socket): void {
    this.stop(client.id);
  }

  @SubscribeMessage('container-apps:follow')
  follow(@ConnectedSocket() client: Socket, @MessageBody() request: { replica: string; tail?: number; key: string }) {
    this.stop(client.id);
    if (!REPLICA.test(request?.replica ?? '')) return { ok: false, key: request?.key, error: 'Unknown replica name' };
    const tail = Math.min(Math.max(Number(request.tail) || 300, 1), 5000);
    const child = this.docker.spawnDockerCli(['logs', '--follow', '--timestamps', '--tail', String(tail), request.replica]);
    const follow: Follow = { child, key: request.key, pending: [] };
    this.follows.set(client.id, follow);
    const push = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').replace(/\0/g, '').split(/\r?\n/)) if (line) follow.pending.push(stream === 'stderr' ? `\u0001${line}` : line);
      follow.timer ??= setTimeout(() => {
        follow.timer = undefined;
        const lines = follow.pending.splice(0);
        if (lines.length) client.emit('container-apps:log', { key: follow.key, lines });
      }, 150);
    };
    child.stdout?.on('data', push('stdout'));
    child.stderr?.on('data', push('stderr'));
    child.once('close', (code) => {
      if (this.follows.get(client.id) === follow) client.emit('container-apps:log', { key: follow.key, lines: [], ended: true, code });
    });
    return { ok: true, key: request.key };
  }

  @SubscribeMessage('container-apps:unfollow')
  unfollow(@ConnectedSocket() client: Socket) {
    this.stop(client.id);
    return { ok: true };
  }

  private stop(clientId: string): void {
    const follow = this.follows.get(clientId);
    if (!follow) return;
    this.follows.delete(clientId);
    if (follow.timer) clearTimeout(follow.timer);
    follow.child.kill();
  }
}
