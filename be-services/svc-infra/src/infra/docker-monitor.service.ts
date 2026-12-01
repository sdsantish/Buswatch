import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';

/**
 * Lecturas del daemon de Docker para el monitor. Primero dockerode (socket, npipe o DOCKER_HOST); si la API
 * no responde —Docker dentro de WSL sin socket expuesto a Windows— la CLI (`docker` o `wsl -- docker`),
 * que habla con el mismo daemon. Los datos son los del daemon en ambos casos; transport dice cuál se usó.
 */

export type Transport = 'api' | 'cli';

export interface PortBinding {
  ip?: string;
  privatePort: number;
  publicPort?: number;
  type: string;
}

export interface ContainerSummary {
  id: string;
  name: string;
  image: string;
  state: string;
  /** Texto de docker ps: "Up 10 minutes (healthy)". */
  status: string;
  health?: 'healthy' | 'unhealthy' | 'starting';
  stack: string | null;
  service?: string;
  ports: PortBinding[];
  createdAt: string;
}

export interface ContainerStats {
  id: string;
  name: string;
  cpuPercent: number;
  memoryBytes: number;
  memoryLimitBytes: number;
  memoryPercent: number;
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007|\u001b[PX^_][^\u001b]*\u001b\\|\u001b[@-Z\\-_]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '').replace(/\r(?!\n)/g, '');
}

/** "0.0.0.0:5432->5432/tcp, [::]:5432->5432/tcp, 5672/tcp" */
export function parsePorts(text: string): PortBinding[] {
  const bindings: PortBinding[] = [];
  const seen = new Set<string>();
  for (const part of text.split(',').map((item) => item.trim()).filter(Boolean)) {
    const mapped = /^(?:(.*):(\d+)(?:-\d+)?->)?(\d+)(?:-\d+)?\/(\w+)$/.exec(part);
    if (!mapped) continue;
    const [, ip, publicPort, privatePort, type] = mapped;
    const binding: PortBinding = { ip: ip?.replace(/^\[|\]$/g, ''), privatePort: Number(privatePort), publicPort: publicPort ? Number(publicPort) : undefined, type };
    // IPv4 e IPv6 publican el mismo puerto: se muestra una vez.
    const key = `${binding.publicPort}:${binding.privatePort}/${binding.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    bindings.push(binding);
  }
  return bindings;
}

/** "23.95MiB / 15.35GiB" -> bytes */
export function parseSize(text: string): number {
  const match = /^([\d.]+)\s*([KMGTP]?i?B)$/i.exec(text.trim());
  if (!match) return 0;
  const units: Record<string, number> = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3, tib: 1024 ** 4 };
  return Math.round(Number(match[1]) * (units[match[2].toLowerCase()] ?? 1));
}

/** Frames multiplexados de docker logs (stream sin TTY): [tipo, 0, 0, 0, tamaño(4)] + datos. */
export function demuxLogs(buffer: Buffer): string {
  let offset = 0;
  const chunks: Buffer[] = [];
  while (offset + 8 <= buffer.length && buffer[offset] <= 2 && buffer[offset + 1] === 0 && buffer[offset + 2] === 0 && buffer[offset + 3] === 0) {
    const size = buffer.readUInt32BE(offset + 4);
    chunks.push(buffer.subarray(offset + 8, offset + 8 + size));
    offset += 8 + size;
  }
  return offset === 0 ? buffer.toString('utf8') : Buffer.concat(chunks).toString('utf8');
}

function healthOf(status: string): ContainerSummary['health'] {
  if (/\(healthy\)/.test(status)) return 'healthy';
  if (/\(unhealthy\)/.test(status)) return 'unhealthy';
  if (/\(health: starting\)/.test(status)) return 'starting';
  return undefined;
}

@Injectable()
export class DockerMonitorService {
  private cached?: { transport: Transport | null; at: number; error?: string; version?: string };

  constructor(private readonly docker: DockerOrchestratorService) {}

  /** API si responde; si no, la CLI. El resultado se recuerda 15 s para no sondear en cada petición. */
  async transport(force = false): Promise<{ transport: Transport | null; error?: string; version?: string }> {
    if (!force && this.cached && Date.now() - this.cached.at < 15_000) return this.cached;
    let result: { transport: Transport | null; error?: string; version?: string };
    const api = await this.docker.status();
    if (api.reachable) {
      result = { transport: 'api', version: api.version };
    } else {
      try {
        const version = await this.docker.runDockerCli(['version', '--format', '{{.Server.Version}}'], { timeoutMs: 15_000 });
        result = { transport: 'cli', version };
      } catch (error) {
        result = { transport: null, error: `API ${api.endpoint}: ${api.error} · CLI: ${(error as Error).message}` };
      }
    }
    this.cached = { ...result, at: Date.now() };
    return result;
  }

  private async require(): Promise<Transport> {
    const { transport, error } = await this.transport();
    if (!transport) throw new ServiceUnavailableException(`Docker is not reachable (${error})`);
    return transport;
  }

  async daemon() {
    const result = await this.transport(true);
    return { reachable: result.transport !== null, transport: result.transport, version: result.version, endpoint: this.docker.endpoint(), error: result.error };
  }

  async containers(): Promise<ContainerSummary[]> {
    if ((await this.require()) === 'api') {
      const list = await this.docker.client.listContainers({ all: true });
      return list.map((container) => ({
        id: container.Id.slice(0, 12),
        name: container.Names[0]?.replace(/^\//, '') ?? container.Id.slice(0, 12),
        image: container.Image,
        state: container.State,
        status: container.Status,
        health: healthOf(container.Status),
        stack: container.Labels['com.docker.compose.project'] ?? null,
        service: container.Labels['com.docker.compose.service'],
        ports: parsePorts(container.Ports.map((port) => (port.PublicPort ? `${port.IP ?? ''}:${port.PublicPort}->${port.PrivatePort}/${port.Type}` : `${port.PrivatePort}/${port.Type}`)).join(',')),
        createdAt: new Date(container.Created * 1000).toISOString(),
      }));
    }
    const output = await this.docker.runDockerCli(['ps', '-a', '--no-trunc', '--format', '{{json .}}']);
    return output
      .split('\n')
      .filter((line) => line.trim().startsWith('{'))
      .map((line) => {
        const row = JSON.parse(line) as Record<string, string>;
        const labels = Object.fromEntries((row.Labels ?? '').split(',').map((pair) => pair.split('=')).filter((pair) => pair.length >= 2).map(([key, ...value]) => [key, value.join('=')]));
        return {
          id: row.ID.slice(0, 12),
          name: row.Names.split(',')[0],
          image: row.Image,
          state: row.State,
          status: row.Status,
          health: healthOf(row.Status),
          stack: labels['com.docker.compose.project'] ?? null,
          service: labels['com.docker.compose.service'],
          ports: parsePorts(row.Ports ?? ''),
          createdAt: new Date(row.CreatedAt.replace(/ ([+-]\d{2})(\d{2}) [A-Z0-9+-]+$/, '$1:$2').replace(' ', 'T')).toISOString(),
        };
      });
  }

  /** CPU y memoria instantáneas de los contenedores en ejecución (docker stats --no-stream). */
  async stats(): Promise<ContainerStats[]> {
    if ((await this.require()) === 'api') {
      const running = await this.docker.client.listContainers();
      return Promise.all(
        running.map(async (summary) => {
          const raw = (await this.docker.client.getContainer(summary.Id).stats({ stream: false })) as unknown as DockerStats;
          return computeStats(summary.Id.slice(0, 12), summary.Names[0]?.replace(/^\//, '') ?? '', raw);
        }),
      );
    }
    const output = await this.docker.runDockerCli(['stats', '--no-stream', '--format', '{{json .}}'], { timeoutMs: 30_000 });
    return output
      .split('\n')
      .filter((line) => line.trim().startsWith('{'))
      .map((line) => {
        const row = JSON.parse(line) as Record<string, string>;
        const [used = '0B', limit = '0B'] = row.MemUsage.split('/').map((item) => item.trim());
        return {
          id: row.ID.slice(0, 12),
          name: row.Name,
          cpuPercent: Number.parseFloat(row.CPUPerc) || 0,
          memoryBytes: parseSize(used),
          memoryLimitBytes: parseSize(limit),
          memoryPercent: Number.parseFloat(row.MemPerc) || 0,
        };
      });
  }

  async logs(id: string, tail: number): Promise<{ lines: string[]; transport: Transport }> {
    const transport = await this.require();
    let text: string;
    if (transport === 'api') {
      const container = this.docker.client.getContainer(id);
      const info = await container.inspect().catch((error: { statusCode?: number }) => {
        throw error.statusCode === 404 ? new NotFoundException(`Container ${id} not found`) : error;
      });
      const buffer = (await container.logs({ stdout: true, stderr: true, tail, timestamps: true, follow: false })) as unknown as Buffer;
      text = info.Config.Tty ? buffer.toString('utf8') : demuxLogs(buffer);
    } else {
      text = await this.docker.runDockerCli(['logs', '--tail', String(tail), '--timestamps', id], { mergeStderr: true, timeoutMs: 30_000 });
    }
    const lines = stripAnsi(text).split('\n').filter((line) => line.length > 0);
    // Con stdout y stderr intercalados por la CLI, el timestamp de cada línea restablece el orden.
    lines.sort((a, b) => a.slice(0, 30).localeCompare(b.slice(0, 30)));
    return { lines: lines.slice(-tail), transport };
  }

  async inspect(id: string) {
    let info: DockerInspect;
    if ((await this.require()) === 'api') {
      info = (await this.docker.client
        .getContainer(id)
        .inspect()
        .catch((error: { statusCode?: number }) => {
          throw error.statusCode === 404 ? new NotFoundException(`Container ${id} not found`) : error;
        })) as unknown as DockerInspect;
    } else {
      const [parsed] = JSON.parse(await this.docker.runDockerCli(['inspect', id])) as DockerInspect[];
      info = parsed;
    }
    return {
      id: info.Id.slice(0, 12),
      name: info.Name.replace(/^\//, ''),
      image: info.Config.Image,
      created: info.Created,
      startedAt: info.State.StartedAt,
      finishedAt: info.State.FinishedAt,
      state: info.State.Status,
      exitCode: info.State.ExitCode,
      restartCount: info.RestartCount,
      health: info.State.Health ? { status: info.State.Health.Status, failingStreak: info.State.Health.FailingStreak, lastOutput: stripAnsi(info.State.Health.Log?.at(-1)?.Output ?? '').trim() } : null,
      command: [...(info.Config.Entrypoint ?? []), ...(info.Config.Cmd ?? [])].join(' '),
      env: (info.Config.Env ?? []).map((entry) => {
        const index = entry.indexOf('=');
        return { key: index < 0 ? entry : entry.slice(0, index), value: index < 0 ? '' : entry.slice(index + 1) };
      }),
      networks: Object.entries(info.NetworkSettings.Networks ?? {}).map(([name, network]) => ({
        name,
        ip: network.IPAddress || null,
        gateway: network.Gateway || null,
        mac: network.MacAddress || null,
        aliases: [...new Set([...(network.Aliases ?? []), ...(network.DNSNames ?? [])])],
      })),
      mounts: (info.Mounts ?? []).map((mount) => ({ type: mount.Type, source: mount.Name ?? mount.Source, destination: mount.Destination, readOnly: !mount.RW })),
      labels: info.Config.Labels ?? {},
    };
  }
}

interface DockerStats {
  cpu_stats: { cpu_usage: { total_usage: number; percpu_usage?: number[] }; system_cpu_usage?: number; online_cpus?: number };
  precpu_stats: { cpu_usage: { total_usage: number }; system_cpu_usage?: number };
  memory_stats: { usage?: number; limit?: number; stats?: { inactive_file?: number; total_inactive_file?: number; cache?: number } };
}

/** El mismo cálculo que `docker stats`: delta de CPU del contenedor / delta del sistema × CPUs; memoria sin caché de páginas. */
export function computeStats(id: string, name: string, raw: DockerStats): ContainerStats {
  const cpuDelta = raw.cpu_stats.cpu_usage.total_usage - raw.precpu_stats.cpu_usage.total_usage;
  const systemDelta = (raw.cpu_stats.system_cpu_usage ?? 0) - (raw.precpu_stats.system_cpu_usage ?? 0);
  const cpus = raw.cpu_stats.online_cpus ?? raw.cpu_stats.cpu_usage.percpu_usage?.length ?? 1;
  const cpuPercent = systemDelta > 0 && cpuDelta > 0 ? (cpuDelta / systemDelta) * cpus * 100 : 0;
  const cache = raw.memory_stats.stats?.inactive_file ?? raw.memory_stats.stats?.total_inactive_file ?? raw.memory_stats.stats?.cache ?? 0;
  const memoryBytes = Math.max(0, (raw.memory_stats.usage ?? 0) - cache);
  const memoryLimitBytes = raw.memory_stats.limit ?? 0;
  return {
    id,
    name,
    cpuPercent: Math.round(cpuPercent * 100) / 100,
    memoryBytes,
    memoryLimitBytes,
    memoryPercent: memoryLimitBytes ? Math.round((memoryBytes / memoryLimitBytes) * 10_000) / 100 : 0,
  };
}

interface DockerInspect {
  Id: string;
  Name: string;
  Created: string;
  RestartCount: number;
  State: { Status: string; StartedAt: string; FinishedAt: string; ExitCode: number; Health?: { Status: string; FailingStreak: number; Log?: Array<{ Output: string }> } };
  Config: { Image: string; Env?: string[]; Cmd?: string[]; Entrypoint?: string[]; Labels?: Record<string, string>; Tty?: boolean };
  NetworkSettings: { Networks?: Record<string, { IPAddress?: string; Gateway?: string; MacAddress?: string; Aliases?: string[]; DNSNames?: string[] }> };
  Mounts?: Array<{ Type: string; Name?: string; Source: string; Destination: string; RW: boolean }>;
}
