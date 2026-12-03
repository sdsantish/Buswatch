import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createConnection } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { ConfigStore, RealtimeService } from '@buswatch/shared-backend';
import { FunctionsAdminService } from './functions-admin.service.js';
import { FunctionsConfigService } from './functions.config.js';
import { identityEnvironment } from './app-identity.js';
import { installedJdks, jdkAt, pickJdk, requiredJavaVersion, withJavaHome } from './java-runtime.js';
import { effectiveSettings, readLocalSettings, resolveKeyVault, type EffectiveSetting } from './app-settings.js';

export type LocalRuntime = 'java-maven' | 'node' | 'dotnet' | 'python' | 'other';
export type LocalStatus = 'stopped' | 'building' | 'starting' | 'running' | 'crashed';

export interface LocalApp {
  id: string;
  name: string;
  /** Raíz del proyecto (donde está host.json / pom.xml). */
  path: string;
  runtime: LocalRuntime;
  port: number;
  /** Overrides set in Buswatch: they win over local.settings.json and the Buswatch defaults. */
  env: Record<string, string>;
  createdAt: string;
}

export interface LocalAppState extends LocalApp {
  status: LocalStatus;
  detail: string;
  pid?: number;
  startedAt?: string;
  exitCode?: number | null;
  /** Carpeta donde corre func start (staging de Maven en Java). */
  scriptRoot?: string;
  hasLocalSettings: boolean;
}

interface Runtime {
  status: LocalStatus;
  detail: string;
  child?: ChildProcess;
  startedAt?: string;
  exitCode?: number | null;
  scriptRoot?: string;
  stopping?: boolean;
  logs: string[];
  pending: string[];
  flush?: NodeJS.Timeout;
  watch?: NodeJS.Timeout;
}

/** .buswatch-data/functions-apps.config.json */
const STORE_KEY = 'functions-apps';
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const WORKER_RUNTIME: Partial<Record<LocalRuntime, string>> = { 'java-maven': 'java', node: 'node', dotnet: 'dotnet-isolated', python: 'python' };

function portFree(port: number): Promise<boolean> {
  return new Promise((done) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(600);
    socket.once('connect', () => (socket.destroy(), done(false)));
    socket.once('timeout', () => (socket.destroy(), done(true)));
    socket.once('error', () => done(true));
  });
}

/** Mata el proceso y sus hijos (mvn/func lanzan java, dotnet, node…). */
function killTree(child: ChildProcess): void {
  if (child.exitCode !== null || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

/**
 * Function Apps locales por ruta: Buswatch compila (Maven/npm), lanza `func start` en su puerto, sigue su
 * estado real (proceso + /admin/host/status) y transmite los logs a la sala "functions".
 * Solo con el backend en el host: dentro de Docker no hay acceso a tus proyectos ni a Maven.
 */
@Injectable()
export class LocalAppsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LocalAppsService.name);
  private apps: LocalApp[] = [];
  private readonly runtimes = new Map<string, Runtime>();

  constructor(
    private readonly store: ConfigStore,
    private readonly hot: FunctionsConfigService,
    private readonly admin: FunctionsAdminService,
    private readonly realtime: RealtimeService,
  ) {}

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<{ apps: LocalApp[] }>(STORE_KEY);
    this.apps = saved?.value.apps ?? [];
  }

  async onModuleDestroy(): Promise<void> {
    for (const runtime of this.runtimes.values()) {
      runtime.stopping = true;
      if (runtime.child) killTree(runtime.child);
    }
  }

  private ensureHost(): void {
    if (existsSync('/.dockerenv')) {
      throw new BadRequestException('Local Function Apps run only when the Buswatch backend runs on your machine (pnpm dev): inside Docker it cannot reach your projects, Maven or Core Tools.');
    }
  }

  private runtime(id: string): Runtime {
    let runtime = this.runtimes.get(id);
    if (!runtime) {
      runtime = { status: 'stopped', detail: 'Not started', logs: [], pending: [] };
      this.runtimes.set(id, runtime);
    }
    return runtime;
  }

  private find(id: string): LocalApp {
    const app = this.apps.find((item) => item.id === id);
    if (!app) throw new NotFoundException(`Local app ${id} not found`);
    return app;
  }

  private view(app: LocalApp): LocalAppState {
    const runtime = this.runtime(app.id);
    return {
      ...app,
      status: runtime.status,
      detail: runtime.detail,
      pid: runtime.child?.exitCode === null ? runtime.child.pid : undefined,
      startedAt: runtime.startedAt,
      exitCode: runtime.exitCode,
      scriptRoot: runtime.scriptRoot,
      hasLocalSettings: existsSync(join(app.path, 'local.settings.json')),
    };
  }

  list(): LocalAppState[] {
    return this.apps.map((app) => this.view(app));
  }

  logs(id: string): string[] {
    this.find(id);
    return this.runtime(id).logs;
  }

  /** Empties the app's log buffer (the process keeps running) and the open tabs' views. */
  clearLogs(id: string): void {
    const app = this.find(id);
    const runtime = this.runtime(id);
    runtime.logs = [];
    runtime.pending = [];
    this.realtime.emit('functions', 'functions:log', { appId: app.id, lines: [], reset: true });
  }

  private async save(): Promise<void> {
    await this.store.write(STORE_KEY, { apps: this.apps });
  }

  private announce(app: LocalApp): void {
    this.realtime.emit('functions', 'functions:app', { app: this.view(app) });
  }

  private setStatus(app: LocalApp, status: LocalStatus, detail: string): void {
    const runtime = this.runtime(app.id);
    runtime.status = status;
    runtime.detail = detail;
    this.announce(app);
  }

  private log(app: LocalApp, text: string): void {
    const runtime = this.runtime(app.id);
    const lines = text.replace(ANSI, '').split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (!lines.length) return;
    runtime.logs.push(...lines);
    runtime.logs.splice(0, Math.max(0, runtime.logs.length - this.hot.config.logLines));
    runtime.pending.push(...lines);
    // Lotes cada 200 ms: un build de Maven escupe cientos de líneas por segundo.
    runtime.flush ??= setTimeout(() => {
      runtime.flush = undefined;
      const batch = runtime.pending.splice(0);
      if (batch.length) this.realtime.emit('functions', 'functions:log', { appId: app.id, lines: batch });
    }, 200);
  }

  /** Detecta el tipo de proyecto por sus archivos. */
  detect(path: string): { path: string; runtime: LocalRuntime; name: string } {
    this.ensureHost();
    const root = resolve(path.trim().replace(/^"|"$/g, ''));
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new BadRequestException(`${root} is not a folder`);
    const files = readdirSync(root);
    const pom = files.includes('pom.xml') ? readFileSync(join(root, 'pom.xml'), 'utf8') : '';
    let runtime: LocalRuntime = 'other';
    if (pom.includes('azure-functions-maven-plugin')) runtime = 'java-maven';
    else if (!files.includes('host.json')) throw new BadRequestException(`${root} has no host.json (nor a pom.xml with azure-functions-maven-plugin): it doesn't look like a Function App`);
    else if (files.includes('package.json')) runtime = 'node';
    else if (files.some((file) => file.endsWith('.csproj'))) runtime = 'dotnet';
    else if (files.includes('requirements.txt') || files.includes('function_app.py')) runtime = 'python';
    const artifact = /<artifactId>([^<]+)<\/artifactId>/.exec(pom.replace(/<parent>[\s\S]*?<\/parent>/, ''))?.[1];
    return { path: root, runtime, name: artifact ?? basename(root) };
  }

  async create(input: { path: string; name?: string; port?: number; env?: Record<string, string> }): Promise<LocalAppState> {
    const detected = this.detect(input.path);
    if (this.apps.some((app) => resolve(app.path) === detected.path)) throw new ConflictException(`${detected.path} is already registered`);
    const used = new Set(this.apps.map((app) => app.port));
    let port = input.port ?? 7071;
    if (!input.port) while (used.has(port)) port += 1;
    if (input.port && used.has(input.port)) throw new ConflictException(`Port ${input.port} is used by another local app`);
    const app: LocalApp = { id: randomUUID(), name: input.name?.trim() || detected.name, path: detected.path, runtime: detected.runtime, port, env: input.env ?? {}, createdAt: new Date().toISOString() };
    this.apps.push(app);
    await this.save();
    this.announce(app);
    return this.view(app);
  }

  async update(id: string, input: { name?: string; port?: number; env?: Record<string, string> }): Promise<LocalAppState> {
    const app = this.find(id);
    if (input.port && this.apps.some((other) => other.id !== id && other.port === input.port)) throw new ConflictException(`Port ${input.port} is used by another local app`);
    Object.assign(app, { ...(input.name ? { name: input.name.trim() } : {}), ...(input.port ? { port: input.port } : {}), ...(input.env ? { env: input.env } : {}) });
    await this.save();
    this.announce(app);
    return this.view(app);
  }

  async remove(id: string): Promise<void> {
    const app = this.find(id);
    await this.stop(id);
    this.apps = this.apps.filter((item) => item.id !== app.id);
    this.runtimes.delete(id);
    await this.save();
    this.realtime.emit('functions', 'functions:app', { app: { ...this.view(app), status: 'stopped' }, removed: true });
  }

  /** Corre un comando con salida al log; resuelve con el código de salida. */
  private run(app: LocalApp, command: string, cwd: string, env: NodeJS.ProcessEnv): Promise<number | null> {
    this.log(app, `$ ${command}  (${cwd})`);
    return new Promise((done, fail) => {
      const child = spawn(command, { cwd, env, shell: true, detached: process.platform !== 'win32' });
      const runtime = this.runtime(app.id);
      runtime.child = child;
      child.stdout?.on('data', (chunk: Buffer) => this.log(app, chunk.toString('utf8')));
      child.stderr?.on('data', (chunk: Buffer) => this.log(app, chunk.toString('utf8')));
      child.once('error', fail);
      child.once('exit', (code) => done(code));
    });
  }

  /** Carpeta de staging que deja el plugin de Maven (target/azure-functions/<app>, con host.json). */
  private stagingDir(app: LocalApp): string | undefined {
    const base = join(app.path, 'target', 'azure-functions');
    if (!existsSync(base)) return undefined;
    const candidates = readdirSync(base)
      .map((name) => join(base, name))
      .filter((dir) => existsSync(join(dir, 'host.json')))
      .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
    return candidates[0];
  }

  /** Layers of the host's variables: Buswatch defaults < identity / local CA < local.settings.json < overrides. */
  async settings(id: string): Promise<{ localSettings: { path: string; exists: boolean; error?: string }; settings: EffectiveSetting[]; base: EffectiveSetting[]; notes: string[] }> {
    const app = this.find(id);
    const local = readLocalSettings(app.path);
    const defaults: Record<string, string> = { AzureWebJobsStorage: 'UseDevelopmentStorage=true' };
    const worker = WORKER_RUNTIME[app.runtime];
    if (worker) defaults.FUNCTIONS_WORKER_RUNTIME = worker;
    // Buswatch Telemetry, as Application Insights would be in Azure: the host reports every invocation
    // (HTTP and Service Bus) as a request, and the Java agent adds traces and dependencies. A connection
    // string in local.settings.json or the overrides wins. The ingestion endpoint is the app's own route
    // (/ai/app/<name>/), so Telemetry shows the app as the sender even when the host or agent sends no role name.
    const telemetry = this.hot.config.telemetryUrl.replace(/\/+$/, '');
    defaults.APPLICATIONINSIGHTS_CONNECTION_STRING = `InstrumentationKey=00000000-0000-0000-0000-000000000000;IngestionEndpoint=${telemetry}/ai/app/${encodeURIComponent(app.name)}/;LiveEndpoint=${telemetry}/live/`;
    if (app.runtime === 'java-maven') defaults.APPLICATIONINSIGHTS_ENABLE_AGENT = 'true';
    // Managed identity (local /msi/token) and trust in the local CA of the Storage RBAC proxy.
    const identity = await identityEnvironment(this.hot.config.identityUrl, app.runtime, { ...process.env, ...local.values, ...app.env });
    return {
      localSettings: { path: local.path, exists: local.exists, error: local.error },
      settings: effectiveSettings({ default: defaults, identity: identity.env, 'local.settings': local.values, override: app.env }),
      // Without the overrides: what each variable falls back to when its override is removed.
      base: effectiveSettings({ default: defaults, identity: identity.env, 'local.settings': local.values, override: {} }),
      notes: [...(local.error ? [local.error] : []), ...identity.notes],
    };
  }

  private async environment(app: LocalApp): Promise<NodeJS.ProcessEnv> {
    const { settings, notes, localSettings } = await this.settings(app.id);
    const resolved = await resolveKeyVault(settings, this.hot.config.vaultUrl);
    for (const note of [...notes, ...resolved.notes]) this.log(app, `[buswatch] ${note}`);
    const count = (source: string) => settings.filter((item) => item.source === source).length;
    this.log(app, `[buswatch] ${settings.length} variables: ${count('local.settings')} from ${localSettings.exists ? 'local.settings.json' : 'local.settings.json (missing)'}, ${count('override')} overrides, ${count('default') + count('identity')} from Buswatch`);
    // Every variable goes to the process: Core Tools skips local.settings.json keys already in the environment.
    const env: NodeJS.ProcessEnv = { ...process.env, ...resolved.env, FORCE_COLOR: '0' };
    return app.runtime === 'java-maven' ? this.javaEnvironment(app, env) : env;
  }

  /**
   * Maven and the Java worker use JAVA_HOME. When the machine's JAVA_HOME is older than what the pom targets
   * (<release>, <javaVersion>…), use the closest installed JDK that satisfies it. A JAVA_HOME set in the
   * app's variables always wins.
   */
  private javaEnvironment(app: LocalApp, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
    if (app.env.JAVA_HOME) {
      this.log(app, `[buswatch] JAVA_HOME from the app's variables: ${app.env.JAVA_HOME}`);
      return withJavaHome(env, app.env.JAVA_HOME);
    }
    const required = requiredJavaVersion(join(app.path, 'pom.xml'));
    if (!required) return env;
    const current = env.JAVA_HOME ? jdkAt(env.JAVA_HOME) : undefined;
    const installed = installedJdks();
    const jdk = pickJdk(required, current, installed);
    if (!jdk) {
      const found = installed.map((item) => item.major).sort((a, b) => a - b).join(', ') || 'none';
      this.log(app, `[buswatch] the pom targets Java ${required} but no installed JDK is ${required}+ (found: ${found}). Install one or set JAVA_HOME in Variables.`);
      return env;
    }
    this.log(app, `[buswatch] Java ${required} required by pom.xml: JDK ${jdk.version} (${jdk.home})${jdk === current ? '' : `, instead of JAVA_HOME ${current ? current.version : env.JAVA_HOME ?? '(unset)'}`}`);
    return jdk === current ? env : withJavaHome(env, jdk.home);
  }

  async start(id: string, options: { build?: boolean } = {}): Promise<LocalAppState> {
    this.ensureHost();
    const app = this.find(id);
    const runtime = this.runtime(id);
    if (['building', 'starting', 'running'].includes(runtime.status)) throw new ConflictException(`${app.name} is already ${runtime.status}`);
    if (!(await portFree(app.port))) throw new ConflictException(`Port ${app.port} is already in use: stop whatever listens there or change the app's port`);
    if (!existsSync(app.path)) throw new BadRequestException(`${app.path} no longer exists`);

    runtime.logs = [];
    runtime.pending = [];
    // Cada corrida empieza con el log vacío también en las pestañas abiertas.
    this.realtime.emit('functions', 'functions:log', { appId: app.id, lines: [], reset: true });
    runtime.exitCode = undefined;
    runtime.stopping = false;
    runtime.startedAt = new Date().toISOString();
    // Arranca en segundo plano: la respuesta vuelve enseguida y el progreso llega por functions:app / functions:log.
    this.setStatus(app, 'starting', 'Preparing the environment (managed identity, local CA)');
    void this.environment(app).then((env) => this.launch(app, env, options.build ?? false)).catch((error: unknown) => {
      if (!runtime.stopping) this.setStatus(app, 'crashed', (error as Error).message);
    });
    return this.view(app);
  }

  private async launch(app: LocalApp, env: NodeJS.ProcessEnv, forceBuild: boolean): Promise<void> {
    const runtime = this.runtime(app.id);
    let scriptRoot = app.path;
    if (app.runtime === 'java-maven') {
      if (forceBuild || !this.stagingDir(app)) {
        this.setStatus(app, 'building', this.hot.config.mavenBuildCommand);
        const code = await this.run(app, this.hot.config.mavenBuildCommand, app.path, env);
        if (runtime.stopping) return;
        if (code !== 0) return this.exited(app, code, 'Maven build failed');
      }
      const staging = this.stagingDir(app);
      if (!staging) return this.setStatus(app, 'crashed', 'No target/azure-functions/<app> with host.json after the build');
      scriptRoot = staging;
    } else if (app.runtime === 'node') {
      if (forceBuild || !existsSync(join(app.path, 'node_modules'))) {
        this.setStatus(app, 'building', 'npm install');
        if ((await this.run(app, 'npm install', app.path, env)) !== 0) return this.exited(app, 1, 'npm install failed');
      }
      const pkg = JSON.parse(readFileSync(join(app.path, 'package.json'), 'utf8')) as { scripts?: Record<string, string> };
      if (pkg.scripts?.build) {
        this.setStatus(app, 'building', 'npm run build');
        if ((await this.run(app, 'npm run build', app.path, env)) !== 0) return this.exited(app, 1, 'npm run build failed');
      }
    }
    if (runtime.stopping) return;
    runtime.scriptRoot = scriptRoot;
    this.setStatus(app, 'starting', `${this.hot.config.funcCommand} start --port ${app.port}`);
    const host = this.run(app, `${this.hot.config.funcCommand} start --port ${app.port}`, scriptRoot, env);
    this.watchReady(app);
    const code = await host;
    this.exited(app, code, 'Functions host exited');
  }

  /** "running" cuando el host responde /admin/host/status, no cuando el proceso existe. */
  private watchReady(app: LocalApp): void {
    const runtime = this.runtime(app.id);
    const deadline = Date.now() + this.hot.config.startTimeoutMs;
    clearInterval(runtime.watch);
    runtime.watch = setInterval(() => {
      if (runtime.status !== 'starting') return clearInterval(runtime.watch);
      void this.admin.hostStatus({ host: 'localhost', port: app.port }).then((status) => {
        if (runtime.status !== 'starting') return;
        if (status.status === 'Running') {
          clearInterval(runtime.watch);
          this.setStatus(app, 'running', `Host ${status.version ?? ''} on http://localhost:${app.port}`.trim());
        } else if (Date.now() > deadline) {
          clearInterval(runtime.watch);
          this.setStatus(app, 'starting', `Still not answering /admin/host/status after ${Math.round(this.hot.config.startTimeoutMs / 1000)} s: check the logs`);
        }
      });
    }, 2000);
  }

  private exited(app: LocalApp, code: number | null, reason: string): void {
    const runtime = this.runtime(app.id);
    clearInterval(runtime.watch);
    runtime.child = undefined;
    runtime.exitCode = code;
    if (runtime.stopping) this.setStatus(app, 'stopped', 'Stopped from Buswatch');
    else this.setStatus(app, 'crashed', `${reason} (exit code ${code ?? 'signal'})`);
  }

  async stop(id: string): Promise<LocalAppState> {
    const app = this.find(id);
    const runtime = this.runtime(id);
    runtime.stopping = true;
    clearInterval(runtime.watch);
    if (runtime.child) {
      killTree(runtime.child);
      this.log(app, '— stopped from Buswatch —');
    }
    if (runtime.status !== 'crashed') this.setStatus(app, 'stopped', 'Stopped from Buswatch');
    return this.view(app);
  }

  async restart(id: string, options: { build?: boolean } = {}): Promise<LocalAppState> {
    const app = this.find(id);
    await this.stop(id);
    // El puerto tarda un momento en liberarse tras matar el árbol de procesos.
    for (let attempt = 0; attempt < 20 && !(await portFree(app.port)); attempt += 1) await new Promise((r) => setTimeout(r, 250));
    this.runtime(id).status = 'stopped';
    return this.start(id, options);
  }
}
