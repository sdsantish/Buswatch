import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { Socket } from 'node:net';
import Docker from 'dockerode';
import { RealtimeService } from '../realtime/realtime.service.js';
import type { Room } from '../realtime/rooms.js';

export interface EnsureContainerOptions {
  containerName: string;
  image: string;
  /** Puerto del contenedor -> puerto del host, p. ej. { "10000": "10000" } o { "5672/tcp": "5672" }. */
  ports: Record<string, string>;
  env?: string[];
  cmd?: string[];
  /** Volúmenes con nombre o binds en formato Docker: "azurite-data:/data". */
  binds?: string[];
  /** Puertos del host a esperar (TCP). Por defecto, todos los de "ports". */
  waitForPorts?: number[];
  waitTimeoutMs?: number;
  /** Sala adicional donde emitir el progreso (siempre se emite también en "infra"). */
  progressRoom?: Room;
}

/** Una pila de contenedores (p. ej. emulador + SQL) con su compose de respaldo y su sonda HTTP. */
export interface StackDefinition {
  name: string;
  /** Contenedores en orden de arranque; creatable=false exige compose si no existen. */
  containers: Array<EnsureContainerOptions & { creatable: boolean }>;
  /** docker-compose de respaldo cuando faltan contenedores o la API de Docker no responde. */
  compose?: { file: string; service?: string };
  /** Disponibilidad real: TCP no basta (docker-proxy y el relay de WSL aceptan antes de tiempo). */
  ready: { url: string; accept: (status: number) => boolean };
  timeoutMs?: number;
  progressRoom?: Room;
}

export interface StackResult {
  service: string;
  status: 'already-running' | 'started' | 'created';
  strategy: 'probe' | 'docker' | 'compose';
  containers: Array<{ containerName: string; status: string; containerId?: string }>;
  elapsedMs: number;
  compose?: { command: string; exitCode: number; output: string[] };
}

export interface EnsureContainerResult {
  status: 'started' | 'already-running' | 'created';
  containerId: string;
  containerName: string;
  elapsedMs: number;
}

export interface ComposeResult {
  exitCode: number;
  command: string;
  output: string[];
}

export interface DockerSettings {
  /** '' = autodetección. Acepta unix:///ruta, npipe:////./pipe/nombre o tcp://host:puerto. */
  dockerHost: string;
  /** Cómo invocar "docker compose": docker en el PATH, a través de WSL, o autodetección. */
  composeCommand: 'auto' | 'docker' | 'wsl';
  /** Distro de WSL donde vive Docker ('' = la predeterminada). */
  wslDistro: string;
  /** Host para las comprobaciones TCP de puertos publicados. '' = autodetección. */
  probeHost: string;
}

const DEFAULT_SETTINGS: DockerSettings = { dockerHost: '', composeCommand: 'auto', wslDistro: '', probeHost: '' };
const runningInContainer = existsSync('/.dockerenv');

function normalizePort(port: string): string {
  return port.includes('/') ? port : `${port}/tcp`;
}

/** C:\ruta\archivo -> /mnt/c/ruta/archivo (para docker compose ejecutado dentro de WSL). */
export function toWslPath(path: string): string {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(path);
  return match ? `/mnt/${match[1].toLowerCase()}/${match[2].replace(/\\/g, '/')}` : path.replace(/\\/g, '/');
}

/**
 * Orquestación de contenedores para que cualquier módulo pueda levantar su infraestructura desde
 * la UI. Emite el progreso en la sala "infra" del Hub (eventos infra:service, infra:pull e
 * infra:compose).
 */
@Injectable()
export class DockerOrchestratorService {
  private readonly logger = new Logger(DockerOrchestratorService.name);
  private settings: DockerSettings = { ...DEFAULT_SETTINGS };
  private docker = new Docker(this.connectionOptions());

  constructor(private readonly realtime: RealtimeService) {}

  /** Lo llama la configuración en caliente del módulo infra. */
  configure(settings: Partial<DockerSettings>): void {
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
    this.docker = new Docker(this.connectionOptions());
    this.logger.log(`Docker endpoint: ${this.endpoint()}`);
  }

  /** Endpoint efectivo, para mostrarlo en la UI. */
  endpoint(): string {
    const options = this.connectionOptions();
    return options.socketPath ? options.socketPath : `${options.protocol ?? 'http'}://${options.host}:${options.port}`;
  }

  get probeHost(): string {
    if (this.settings.probeHost) return this.settings.probeHost;
    return runningInContainer ? 'host.docker.internal' : '127.0.0.1';
  }

  private connectionOptions(): Docker.DockerOptions {
    const host = this.settings?.dockerHost || process.env.DOCKER_HOST || '';
    if (host.startsWith('unix://')) return { socketPath: host.slice('unix://'.length) };
    if (host.startsWith('npipe://')) return { socketPath: host.slice('npipe://'.length).replace(/\//g, '\\') };
    if (host.startsWith('tcp://') || host.startsWith('http://')) {
      const url = new URL(host.replace(/^tcp:/, 'http:'));
      return { host: url.hostname, port: Number(url.port || 2375), protocol: 'http' };
    }
    if (process.platform === 'win32') return { socketPath: '//./pipe/docker_engine' };
    return { socketPath: '/var/run/docker.sock' };
  }

  /** Ping al daemon: si responde, versión y número de contenedores. */
  async status(): Promise<{ reachable: boolean; endpoint: string; version?: string; containers?: number; error?: string }> {
    try {
      const info = (await this.docker.info()) as { ServerVersion?: string; Containers?: number };
      return { reachable: true, endpoint: this.endpoint(), version: info.ServerVersion, containers: info.Containers };
    } catch (error) {
      return { reachable: false, endpoint: this.endpoint(), error: error instanceof Error ? error.message : String(error) };
    }
  }

  /** Cliente dockerode vigente (para lecturas que no cubre este servicio: stats, logs, inspect). */
  get client(): Docker {
    return this.docker;
  }

  /**
   * start / stop / restart sobre un contenedor existente (por id o nombre). Devuelve el estado
   * final leído del daemon y publica el cambio en la sala "infra".
   */
  async containerAction(idOrName: string, action: 'start' | 'stop' | 'restart'): Promise<{ id: string; name: string; state: string }> {
    const container = this.docker.getContainer(idOrName);
    let result: { id: string; name: string; state: string };
    try {
      try {
        if (action === 'start') await container.start();
        else if (action === 'stop') await container.stop({ t: 10 });
        else await container.restart({ t: 10 });
      } catch (error) {
        // 304: ya estaba en ese estado; no es un error para el usuario.
        if ((error as { statusCode?: number }).statusCode !== 304) throw error;
      }
      const info = await container.inspect();
      result = { id: info.Id.slice(0, 12), name: info.Name.replace(/^\//, ''), state: info.State.Status };
    } catch (error) {
      // Con statusCode respondió el daemon (404, 500…): ese error es el real.
      if ((error as { statusCode?: number }).statusCode) throw error;
      // Sin acceso a la API (Docker dentro de WSL sin socket expuesto): la CLI sí llega.
      this.logger.warn(`Docker API unreachable (${(error as Error).message}); using the docker CLI`);
      result = await this.containerActionViaCli(idOrName, action);
    }
    this.realtime.emit('infra', 'infra:container', { ...result, action });
    return result;
  }

  /**
   * docker del PATH o docker dentro de WSL (la misma elección que composeInvocation). Lo usan las
   * lecturas de svc-infra cuando la API del daemon no es alcanzable. mergeStderr junta ambas salidas
   * (docker logs escribe en stderr lo que el contenedor escribió en stderr).
   */
  runDockerCli(args: string[], options: { mergeStderr?: boolean; timeoutMs?: number } = {}): Promise<string> {
    const { command, prefix } = this.composeInvocation();
    // composeInvocation termina en "compose": se quita para usar la CLI de docker.
    const base = prefix.slice(0, -1);
    return new Promise((resolve, reject) => {
      const child = spawn(command, [...base, ...args], { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8').replace(/\0/g, '')));
      child.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8').replace(/\0/g, '');
        stderr += text;
        if (options.mergeStderr) stdout += text;
      });
      const timer = setTimeout(() => child.kill(), options.timeoutMs ?? 60_000);
      child.once('error', (error) => {
        clearTimeout(timer);
        reject(new ServiceUnavailableException(`Cannot run "${command}": ${error.message}`));
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(options.mergeStderr ? stdout : stdout.trim());
        else reject(new ServiceUnavailableException(stderr.trim() || `${command} ${[...base, ...args].join(' ')} exited with ${code}`));
      });
    });
  }

  /**
   * Long-running docker CLI process (build, pull, logs -f) whose output the caller streams. Paths in
   * args must already go through mapPath (Windows → WSL when docker runs inside WSL).
   */
  spawnDockerCli(args: string[]): ChildProcess {
    const { command, prefix } = this.composeInvocation();
    return spawn(command, [...prefix.slice(0, -1), ...args], { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
  }

  /** Converts a host path for the docker CLI in use (C:\x → /mnt/c/x when docker runs inside WSL). */
  dockerPath(path: string): string {
    return this.composeInvocation().mapPath(path);
  }

  private async containerActionViaCli(idOrName: string, action: 'start' | 'stop' | 'restart') {
    await this.runDockerCli(action === 'start' ? ['start', idOrName] : [action, '-t', '10', idOrName]);
    const [id = '', name = '', state = ''] = (await this.runDockerCli(['inspect', '--format', '{{.Id}} {{.Name}} {{.State.Status}}', idOrName])).split(' ');
    return { id: id.slice(0, 12), name: name.replace(/^\//, ''), state };
  }

  /** Estado de un contenedor por nombre exacto, o null si no existe. */
  async containerState(containerName: string): Promise<string | null> {
    const found = await this.docker.listContainers({ all: true, filters: { name: [`^/${containerName}$`] } });
    return found[0]?.State ?? null;
  }

  async listContainers() {
    const containers = await this.docker.listContainers({ all: true });
    return containers.map((container) => ({
      id: container.Id.slice(0, 12),
      name: container.Names[0]?.replace(/^\//, ''),
      image: container.Image,
      state: container.State,
      status: container.Status,
      ports: container.Ports.filter((port) => port.PublicPort).map((port) => `${port.PublicPort}->${port.PrivatePort}/${port.Type}`),
    }));
  }

  /**
   * 1. Busca el contenedor por nombre (o, si no existe, uno que use la imagen).
   * 2. Si está detenido, lo arranca; si no existe, hace pull (con progreso) y lo crea.
   * 3. Espera a que los puertos respondan por TCP antes de devolver.
   */
  async ensureContainerRunning(options: EnsureContainerOptions): Promise<EnsureContainerResult> {
    const started = Date.now();
    const { containerName } = options;
    const phase = (name: string, detail?: string) =>
      this.progress(options.progressRoom, 'infra:service', { containerName, phase: name, detail });

    try {
      const byName = await this.docker.listContainers({ all: true, filters: { name: [`^/${containerName}$`] } });
      const byImage = byName.length ? [] : await this.docker.listContainers({ all: true, filters: { ancestor: [options.image] } });
      const existing = byName[0] ?? byImage[0];

      let status: EnsureContainerResult['status'];
      let containerId: string;
      if (existing) {
        containerId = existing.Id;
        const container = this.docker.getContainer(existing.Id);
        if (existing.State === 'running') {
          status = 'already-running';
        } else if (existing.State === 'paused') {
          phase('starting', 'unpausing');
          await container.unpause();
          status = 'started';
        } else {
          phase('starting', existing.Names[0]?.replace(/^\//, ''));
          await container.start();
          status = 'started';
        }
      } else {
        await this.pullIfMissing(options.image, containerName, options.progressRoom);
        phase('creating', options.image);
        const exposed = Object.fromEntries(Object.keys(options.ports).map((port) => [normalizePort(port), {}]));
        const bindings = Object.fromEntries(
          Object.entries(options.ports).map(([port, hostPort]) => [normalizePort(port), [{ HostPort: String(hostPort) }]]),
        );
        const container = await this.docker.createContainer({
          name: containerName,
          Image: options.image,
          Env: options.env,
          Cmd: options.cmd,
          ExposedPorts: exposed,
          HostConfig: { PortBindings: bindings, Binds: options.binds, RestartPolicy: { Name: 'unless-stopped' } },
          Labels: { 'buswatch.managed': 'true' },
        });
        phase('starting', containerName);
        await container.start();
        containerId = container.id;
        status = 'created';
      }

      const ports = options.waitForPorts ?? Object.values(options.ports).map(Number);
      phase('waiting', `${this.probeHost}:${ports.join(', ')}`);
      await this.waitForPorts(ports, options.waitTimeoutMs ?? 90_000);
      phase('ready');
      return { status, containerId: containerId.slice(0, 12), containerName, elapsedMs: Date.now() - started };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      phase('failed', message);
      if (/ENOENT|ECONNREFUSED|connect/i.test(message)) {
        throw new ServiceUnavailableException(`Docker is not reachable at ${this.endpoint()} (${message})`);
      }
      throw error;
    }
  }

  private async pullIfMissing(image: string, containerName: string, room?: Room): Promise<void> {
    try {
      await this.docker.getImage(image).inspect();
      return;
    } catch {
      // No está local: hay que descargarla.
    }
    this.progress(room, 'infra:service', { containerName, phase: 'pulling', detail: image });
    const stream = await this.docker.pull(image);
    await new Promise<void>((resolve, reject) => {
      let last = 0;
      this.docker.modem.followProgress(
        stream,
        (error) => (error ? reject(error) : resolve()),
        (event: { status?: string; id?: string; progressDetail?: { current?: number; total?: number } }) => {
          // Throttle: un evento cada 250 ms como mucho.
          if (Date.now() - last < 250) return;
          last = Date.now();
          this.progress(room, 'infra:pull', {
            image,
            containerName,
            layer: event.id,
            status: event.status,
            current: event.progressDetail?.current,
            total: event.progressDetail?.total,
          });
        },
      );
    });
  }

  /** Espera a que todos los puertos acepten conexiones TCP. */
  async waitForPorts(ports: number[], timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (const port of ports) {
      while (!(await this.tcpProbe(this.probeHost, port))) {
        if (Date.now() > deadline) throw new Error(`Port ${this.probeHost}:${port} did not open within ${Math.round(timeoutMs / 1000)} s`);
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }

  tcpProbe(host: string, port: number, timeoutMs = 1000): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new Socket();
      const done = (open: boolean) => {
        socket.destroy();
        resolve(open);
      };
      socket.setTimeout(timeoutMs);
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false));
      socket.once('error', () => done(false));
      socket.connect(port, host);
    });
  }

  /** Progreso: siempre en la sala "infra" y, si se pide, también en la del módulo que lo solicitó. */
  private progress(room: Room | undefined, event: string, payload: object): void {
    this.realtime.emit('infra', event, payload);
    if (room && room !== 'infra') this.realtime.emit(room, event, payload);
  }

  async isReady(ready: StackDefinition['ready']): Promise<boolean> {
    try {
      const response = await fetch(ready.url.replace('{host}', this.probeHost), { signal: AbortSignal.timeout(2000) });
      return ready.accept(response.status);
    } catch {
      return false;
    }
  }

  async waitReady(ready: StackDefinition['ready'], timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!(await this.isReady(ready))) {
      if (Date.now() > deadline) {
        throw new ServiceUnavailableException(`Not ready at ${ready.url.replace('{host}', this.probeHost)} within ${Math.round(timeoutMs / 1000)} s`);
      }
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
  }

  /**
   * Levanta una pila completa:
   * 1. Si la sonda HTTP ya responde, no hace nada.
   * 2. Con la API de Docker: arranca los contenedores existentes y crea los que se pueden crear.
   * 3. Si faltan contenedores no creables o Docker no responde: docker compose up con el archivo configurado.
   * 4. Espera a que la sonda HTTP responda.
   */
  async ensureStack(stack: StackDefinition): Promise<StackResult> {
    const started = Date.now();
    const room = stack.progressRoom;
    const timeoutMs = stack.timeoutMs ?? 120_000;
    const finish = (result: Omit<StackResult, 'service' | 'elapsedMs'>): StackResult => {
      const payload = { service: stack.name, ...result, elapsedMs: Date.now() - started };
      this.progress(room, 'infra:ensure', { service: stack.name, phase: 'done', status: payload.status, strategy: payload.strategy });
      this.logger.log(`${stack.name}: ${payload.status} via ${payload.strategy} in ${payload.elapsedMs} ms`);
      return payload;
    };
    this.progress(room, 'infra:ensure', { service: stack.name, phase: 'start' });

    if (await this.isReady(stack.ready)) return finish({ status: 'already-running', strategy: 'probe', containers: [] });

    const daemon = await this.status();
    if (daemon.reachable) {
      const states = await Promise.all(stack.containers.map((container) => this.containerState(container.containerName)));
      const missing = stack.containers.filter((container, index) => states[index] === null && !container.creatable);
      if (missing.length === 0) {
        const results: EnsureContainerResult[] = [];
        for (const container of stack.containers) results.push(await this.ensureContainerRunning({ ...container, progressRoom: room }));
        this.progress(room, 'infra:ensure', { service: stack.name, phase: 'waiting', url: stack.ready.url });
        await this.waitReady(stack.ready, timeoutMs);
        return finish({
          status: results.some((r) => r.status === 'created') ? 'created' : results.some((r) => r.status === 'started') ? 'started' : 'already-running',
          strategy: 'docker',
          containers: results.map((r) => ({ containerName: r.containerName, status: r.status, containerId: r.containerId })),
        });
      }
      if (!stack.compose?.file) {
        throw new ServiceUnavailableException(
          `${missing.map((c) => c.containerName).join(', ')} does not exist and needs docker compose: configure a compose file for ${stack.name}.`,
        );
      }
    } else if (!stack.compose?.file) {
      throw new ServiceUnavailableException(
        `Docker is not reachable at ${daemon.endpoint} (${daemon.error}). Configure dockerHost in the infra settings or a compose file for ${stack.name}.`,
      );
    }

    const result = await this.composeUp(stack.compose!.file, stack.compose!.service || undefined, room);
    if (result.exitCode !== 0) {
      throw new ServiceUnavailableException(`docker compose exited with ${result.exitCode}: ${result.output.slice(-3).join(' | ')}`);
    }
    this.progress(room, 'infra:ensure', { service: stack.name, phase: 'waiting', url: stack.ready.url });
    await this.waitReady(stack.ready, timeoutMs);
    return finish({
      status: 'started',
      strategy: 'compose',
      containers: [],
      compose: { command: result.command, exitCode: result.exitCode, output: result.output },
    });
  }

  /** Comando efectivo para "docker compose": docker del PATH o docker dentro de WSL. */
  composeInvocation(): { command: string; prefix: string[]; mapPath: (path: string) => string } {
    const viaWsl = () => ({
      command: 'wsl',
      prefix: [...(this.settings.wslDistro ? ['-d', this.settings.wslDistro] : []), '--exec', 'docker', 'compose'],
      mapPath: toWslPath,
    });
    const viaDocker = () => ({ command: 'docker', prefix: ['compose'], mapPath: (path: string) => path });
    if (this.settings.composeCommand === 'wsl') return viaWsl();
    if (this.settings.composeCommand === 'docker') return viaDocker();
    if (process.platform === 'win32') {
      const docker = spawnSync('docker', ['--version'], { stdio: 'ignore', shell: false });
      if (docker.status === 0) return viaDocker();
      const wsl = spawnSync('wsl', ['--status'], { stdio: 'ignore', shell: false });
      if (wsl.status === 0) return viaWsl();
    }
    return viaDocker();
  }

  /** docker compose -f <archivo> up -d [servicio], con la salida emitida en vivo a la sala infra. */
  composeUp(composeFilePath: string, serviceName?: string, room?: Room): Promise<ComposeResult> {
    if (!composeFilePath) return Promise.reject(new Error('No docker-compose file configured'));
    const { command, prefix, mapPath } = this.composeInvocation();
    const args = [...prefix, '-f', mapPath(composeFilePath), 'up', '-d', ...(serviceName ? [serviceName] : [])];
    const printable = `${command} ${args.join(' ')}`;
    this.logger.log(printable);
    this.progress(room, 'infra:compose', { phase: 'start', command: printable });

    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
      const output: string[] = [];
      const onData = (chunk: Buffer) => {
        for (const line of chunk.toString('utf8').replace(/\0/g, '').split(/\r?\n/)) {
          if (!line.trim()) continue;
          output.push(line);
          this.progress(room, 'infra:compose', { phase: 'output', line });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      const timer = setTimeout(() => child.kill(), 10 * 60_000);
      child.once('error', (error) => {
        clearTimeout(timer);
        this.progress(room, 'infra:compose', { phase: 'failed', error: error.message });
        reject(new ServiceUnavailableException(`Cannot run "${command}": ${error.message}`));
      });
      child.once('close', (code) => {
        clearTimeout(timer);
        const exitCode = code ?? -1;
        this.progress(room, 'infra:compose', { phase: exitCode === 0 ? 'done' : 'failed', exitCode });
        resolve({ exitCode, command: printable, output: output.slice(-50) });
      });
    });
  }
}
