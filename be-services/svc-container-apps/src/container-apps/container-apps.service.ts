import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { ConfigStore, DockerOrchestratorService, RealtimeService, resolveDataDir } from '@buswatch/shared-backend';
import { ContainerAppsConfigService } from './container-apps.config.js';
import type { CreateAppDto, ImportStateDto, RevisionTemplateDto } from './container-apps.dto.js';
import { IngressService } from './ingress.service.js';
import { LOCAL_FILES_CONTEXT, LOCAL_FILES_IMAGE_PATH, generatedContextFiles, generatedDockerfile, keyVaultReference, localFilesDir, parseEnvFile } from './project.js';

export type RevisionTemplate = InstanceType<typeof RevisionTemplateDto>;

export interface Environment {
  name: string;
  createdAt: string;
}

export interface Revision {
  /** <app>--rev001 */
  name: string;
  index: number;
  template: RevisionTemplate;
  /** Image the replicas run: the template image, or the tag built from the Dockerfile. */
  image?: string;
  status: 'provisioning' | 'ready' | 'failed';
  error?: string;
  createdAt: string;
}

export interface ContainerApp {
  name: string;
  environment: string;
  /** Desired replicas of the active revision (0 = scaled to zero, definitions kept). */
  replicas: number;
  activeRevision?: string;
  revisions: Revision[];
  createdAt: string;
  updatedAt: string;
}

interface State {
  environments: Environment[];
  apps: ContainerApp[];
}

export interface ReplicaInfo {
  id: string;
  name: string;
  app: string;
  revision: string;
  state: string;
  status: string;
  startedAt?: string;
  exitCode?: number;
  error?: string;
  ip?: string;
  hostPort?: number;
  image: string;
  /** Times Docker restarted it (--restart unless-stopped). */
  restartCount?: number;
}

export interface ReplicaStats {
  cpuPercent: number;
  memoryMb: number;
}

const STATE_FILE = 'container-apps-state';
const LABEL = { app: 'buswatch.aca.app', revision: 'buswatch.aca.revision', env: 'buswatch.aca.env' } as const;
const DEPLOY_LOG_LINES = 800;
/** Seconds every new replica must stay up (and never restart) before a revision is active. */
const STABLE_CHECKS = 5;

export const networkOf = (environment: string) => `buswatch-aca-${environment}`;

/**
 * Azure Container Apps on the local Docker engine. An environment is a bridge network where apps find
 * each other by name; each app runs replicas of one active revision (single revision mode). A deploy
 * creates a new revision: build or pull, start its replicas, then remove the previous revision's
 * containers. Definitions live in .buswatch-data; containers carry labels, so Docker is the runtime truth.
 */
@Injectable()
export class ContainerAppsService implements OnModuleInit {
  private readonly logger = new Logger(ContainerAppsService.name);
  private state: State = { environments: [], apps: [] };
  private saving: Promise<unknown> = Promise.resolve();
  private readonly locks = new Map<string, Promise<unknown>>();
  /** App name → revision being deployed and its phase. */
  private readonly provisioning = new Map<string, { revision: string; phase: string }>();
  private readonly deployLogs = new Map<string, string[]>();

  constructor(
    private readonly store: ConfigStore,
    private readonly docker: DockerOrchestratorService,
    private readonly realtime: RealtimeService,
    private readonly hot: ContainerAppsConfigService,
    private readonly ingress: IngressService,
  ) {}

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<State>(STATE_FILE);
    this.state = { environments: saved?.value.environments ?? [], apps: saved?.value.apps ?? [] };
    // A deploy that was running when the backend stopped never finished.
    for (const app of this.state.apps) for (const revision of app.revisions) if (revision.status === 'provisioning') Object.assign(revision, { status: 'failed', error: 'Interrupted by a backend restart' });
    this.logger.log(`${this.state.environments.length} environment(s), ${this.state.apps.length} app(s)`);
    // Ingress listeners live in this process: reopen them for the replicas already running.
    void this.syncAllIngress().catch((error: unknown) => this.logger.warn(`Ingress not restored: ${(error as Error).message}`));
  }

  // ---------------------------------------------------------------- state

  get definitions(): State {
    return this.state;
  }

  private async persist(): Promise<void> {
    this.saving = this.saving.then(() => this.store.write(STATE_FILE, this.state)).catch((error: unknown) => this.logger.error(`Could not save Container Apps: ${String(error)}`));
    await this.saving;
  }

  private changed(app: string, removed = false): void {
    this.realtime.emit('container-apps', 'container-apps:changed', { app, removed });
  }

  find(name: string): ContainerApp {
    const app = this.state.apps.find((item) => item.name === name);
    if (!app) throw new NotFoundException(`Container App ${name} not found`);
    return app;
  }

  activeRevision(app: ContainerApp): Revision | undefined {
    return app.revisions.find((revision) => revision.name === app.activeRevision);
  }

  provisioningOf(name: string) {
    return this.provisioning.get(name);
  }

  deployLog(name: string): string[] {
    return this.deployLogs.get(name) ?? [];
  }

  private log(app: string, revision: string, phase: string, line?: string): void {
    const lines = this.deployLogs.get(app) ?? [];
    if (line !== undefined) {
      lines.push(line);
      lines.splice(0, Math.max(0, lines.length - DEPLOY_LOG_LINES));
      this.deployLogs.set(app, lines);
    }
    this.realtime.emit('container-apps', 'container-apps:deploy', { app, revision, phase, line });
  }

  /** One operation at a time per app: deploys, scales and rollbacks queue behind each other. */
  private exclusive<T>(name: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(name) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.locks.set(name, next.finally(() => this.locks.get(name) === next && this.locks.delete(name)));
    return next;
  }

  // ---------------------------------------------------------------- environments

  async createEnvironment(name: string): Promise<Environment> {
    if (this.state.environments.some((item) => item.name === name)) throw new ConflictException(`Environment ${name} already exists`);
    await this.ensureNetwork(name);
    const environment = { name, createdAt: new Date().toISOString() };
    this.state.environments.push(environment);
    await this.persist();
    this.changed('');
    return environment;
  }

  async deleteEnvironment(name: string): Promise<void> {
    if (!this.state.environments.some((item) => item.name === name)) throw new NotFoundException(`Environment ${name} not found`);
    const apps = this.state.apps.filter((app) => app.environment === name);
    if (apps.length) throw new ConflictException(`Delete its apps first: ${apps.map((app) => app.name).join(', ')}`);
    await this.docker.runDockerCli(['network', 'rm', networkOf(name)]).catch((error: Error) => {
      if (!/not found|No such network/i.test(error.message)) throw error;
    });
    this.state.environments = this.state.environments.filter((item) => item.name !== name);
    await this.persist();
    this.changed('');
  }

  private async ensureNetwork(environment: string): Promise<void> {
    const network = networkOf(environment);
    const existing = await this.docker.runDockerCli(['network', 'ls', '--filter', `name=^${network}$`, '--format', '{{.Name}}']);
    if (existing.split('\n').includes(network)) return;
    await this.docker.runDockerCli(['network', 'create', '--driver', 'bridge', '--label', `${LABEL.env}=${environment}`, network]);
  }

  // ---------------------------------------------------------------- apps and revisions

  async createApp(dto: CreateAppDto): Promise<ContainerApp> {
    if (this.state.apps.some((app) => app.name === dto.name)) throw new ConflictException(`Container App ${dto.name} already exists`);
    if (!this.state.environments.some((item) => item.name === dto.environment)) throw new NotFoundException(`Environment ${dto.environment} not found`);
    this.checkReplicas(dto.replicas);
    const now = new Date().toISOString();
    const app: ContainerApp = { name: dto.name, environment: dto.environment, replicas: dto.replicas, revisions: [], createdAt: now, updatedAt: now };
    const revision = this.newRevision(app, this.validTemplate(dto.template, app));
    this.state.apps.push(app);
    await this.persist();
    this.deployLogs.set(app.name, []);
    void this.exclusive(app.name, () => this.deploy(app, revision));
    this.changed(app.name);
    return app;
  }

  /** Deploy / Create New Revision: any change to image, env, ingress or resources is a new revision. */
  async createRevision(name: string, template: RevisionTemplate): Promise<Revision> {
    const app = this.find(name);
    const revision = this.newRevision(app, this.validTemplate(template, app));
    await this.persist();
    this.deployLogs.set(app.name, []);
    void this.exclusive(app.name, () => this.deploy(app, revision));
    this.changed(app.name);
    return revision;
  }

  /** Rollback: run an earlier revision again with the current replica count. */
  async activate(name: string, revisionName: string): Promise<Revision> {
    const app = this.find(name);
    const revision = app.revisions.find((item) => item.name === revisionName);
    if (!revision) throw new NotFoundException(`Revision ${revisionName} not found`);
    if (revision.name === app.activeRevision && revision.status === 'ready') throw new ConflictException(`${revisionName} is already active`);
    this.deployLogs.set(app.name, []);
    void this.exclusive(app.name, () => this.deploy(app, revision));
    return revision;
  }

  private newRevision(app: ContainerApp, template: RevisionTemplate): Revision {
    const index = Math.max(0, ...app.revisions.map((item) => item.index)) + 1;
    const revision: Revision = { name: `${app.name}--rev${String(index).padStart(3, '0')}`, index, template, status: 'provisioning', createdAt: new Date().toISOString() };
    app.revisions.push(revision);
    app.updatedAt = revision.createdAt;
    return revision;
  }

  private validTemplate(template: RevisionTemplate, app: ContainerApp): RevisionTemplate {
    if (template.source === 'image' && !template.image) throw new BadRequestException('image is required for source=image');
    if (template.source === 'project') {
      const project = template.project;
      if (!project) throw new BadRequestException('project is required for source=project');
      if (!existsSync(project.path) || !statSync(project.path).isDirectory()) throw new BadRequestException(`${project.path} is not a folder on this machine`);
      if (!project.dockerfile.startsWith('@buswatch/') && !existsSync(this.projectFile(project.path, project.dockerfile))) throw new BadRequestException(`${project.dockerfile} does not exist in ${project.path}`);
      for (const file of [project.envFile, project.secretsFile]) if (file && !existsSync(this.projectFile(project.path, file))) throw new BadRequestException(`${file} does not exist in ${project.path}`);
      if (project.prebuild?.trim() && existsSync('/.dockerenv')) throw new BadRequestException('Pre-build commands run on the host: start the backend with pnpm dev (not in Docker)');
      if (project.javaHome && !existsSync(project.javaHome)) throw new BadRequestException(`JAVA_HOME ${project.javaHome} does not exist`);
    }
    if (template.source === 'dockerfile') {
      if (!template.dockerfile) throw new BadRequestException('dockerfile is required for source=dockerfile');
      if (!existsSync(template.dockerfile) || !statSync(template.dockerfile).isFile()) throw new BadRequestException(`${template.dockerfile} is not a file on this machine`);
      if (template.context && !existsSync(template.context)) throw new BadRequestException(`Build context ${template.context} does not exist`);
    }
    const names = new Set<string>();
    for (const variable of template.env) {
      if (names.has(variable.name)) throw new BadRequestException(`Environment variable ${variable.name} is defined twice`);
      names.add(variable.name);
    }
    const hostPort = template.ingress.enabled && template.ingress.external ? template.ingress.hostPort : undefined;
    if (hostPort) {
      const clash = this.state.apps.find((other) => other.name !== app.name && this.hostPortOf(other) === hostPort);
      if (clash) throw new ConflictException(`Host port ${hostPort} is already the ingress of ${clash.name}`);
    }
    return { ...template, image: template.source === 'image' ? template.image : undefined, project: template.source === 'project' ? template.project : undefined, env: template.env.map((item) => (item.secretRef ? { name: item.name, secretRef: item.secretRef } : { name: item.name, value: item.value ?? '' })) };
  }

  hostPortOf(app: ContainerApp): number | undefined {
    const ingress = this.activeRevision(app)?.template.ingress;
    return ingress?.enabled && ingress.external ? ingress.hostPort : undefined;
  }

  private checkReplicas(replicas: number): void {
    if (replicas > this.hot.config.maxReplicas) throw new BadRequestException(`At most ${this.hot.config.maxReplicas} replicas (maxReplicas in Settings)`);
  }

  private async deploy(app: ContainerApp, revision: Revision): Promise<void> {
    const phase = (name: string, line?: string) => {
      this.provisioning.set(app.name, { revision: revision.name, phase: name });
      this.log(app.name, revision.name, name, line);
      this.changed(app.name);
    };
    revision.status = 'provisioning';
    revision.error = undefined;
    try {
      phase('image', `▸ ${revision.name}: preparing the image`);
      revision.image = await this.prepareImage(app, revision, (line) => this.log(app.name, revision.name, 'image', line));
      phase('network', `▸ network ${networkOf(app.environment)}`);
      await this.ensureNetwork(app.environment);
      const { ingress } = revision.template;
      if (ingress.enabled && ingress.external && !ingress.hostPort) ingress.hostPort = await this.freeIngressPort(app);
      phase('start', `▸ starting ${app.replicas} replica(s) of ${revision.name}`);
      await this.reconcileReplicas(app, revision, app.replicas, (line) => this.log(app.name, revision.name, 'start', line));
      // Single revision mode: once the new replicas run, the previous revision's containers go away.
      const previous = (await this.replicas(app.name)).filter((replica) => replica.revision !== revision.name);
      if (previous.length) {
        phase('cleanup', `▸ removing ${previous.length} replica(s) of ${[...new Set(previous.map((item) => item.revision))].join(', ')}`);
        await this.remove(previous.map((replica) => replica.id));
      }
      revision.status = 'ready';
      app.activeRevision = revision.name;
      app.updatedAt = new Date().toISOString();
      await this.persist();
      await this.syncIngress(app);
      phase('done', `✓ ${revision.name} is active (${app.replicas} replica(s))`);
    } catch (error) {
      revision.status = 'failed';
      revision.error = (error as Error).message;
      await this.persist();
      // The failed revision's containers are removed; the previous active revision keeps running.
      const leftovers = (await this.replicas(app.name).catch(() => [])).filter((replica) => replica.revision === revision.name && revision.name !== app.activeRevision);
      if (leftovers.length) await this.remove(leftovers.map((replica) => replica.id)).catch(() => undefined);
      phase('failed', `✗ ${revision.error}`);
    } finally {
      this.provisioning.delete(app.name);
      this.changed(app.name);
    }
  }

  async scale(name: string, replicas: number): Promise<ContainerApp> {
    const app = this.find(name);
    this.checkReplicas(replicas);
    await this.exclusive(name, async () => {
      app.replicas = replicas;
      app.updatedAt = new Date().toISOString();
      await this.persist();
      const revision = this.activeRevision(app);
      if (revision?.image) {
        await this.reconcileReplicas(app, revision, replicas, (line) => this.log(app.name, revision.name, 'scale', line));
        await this.syncIngress(app);
      }
    });
    this.changed(name);
    return app;
  }

  async restart(name: string): Promise<void> {
    const app = this.find(name);
    await this.exclusive(name, async () => {
      const replicas = (await this.replicas(name)).filter((replica) => replica.revision === app.activeRevision);
      if (!replicas.length) throw new ConflictException(`${name} has no replicas to restart (scaled to 0)`);
      await this.docker.runDockerCli(['restart', '-t', '10', ...replicas.map((replica) => replica.id)], { timeoutMs: 120_000 });
      await this.syncIngress(app);
    });
    this.changed(name);
  }

  async deleteApp(name: string): Promise<void> {
    this.find(name);
    await this.exclusive(name, async () => {
      const replicas = await this.replicas(name);
      if (replicas.length) await this.remove(replicas.map((replica) => replica.id));
      this.ingress.close(name);
      // Images Buswatch built for its revisions (buswatch-aca/<app>:revNNN) and the generated Dockerfile go too.
      const built = (await this.docker.runDockerCli(['images', '-q', `buswatch-aca/${name}`]).catch(() => '')).split(/\s+/).filter(Boolean);
      if (built.length) await this.docker.runDockerCli(['rmi', '-f', ...new Set(built)], { timeoutMs: 120_000 }).catch((error: Error) => this.logger.warn(`Images of ${name} not removed: ${error.message}`));
      await rm(join(resolveDataDir(), 'container-apps', name), { recursive: true, force: true });
      this.state.apps = this.state.apps.filter((app) => app.name !== name);
      this.deployLogs.delete(name);
      await this.persist();
    });
    this.changed(name, true);
  }

  // ---------------------------------------------------------------- replicas

  /** Starts or removes replicas of the revision until `count` run; waits until all of them are running. */
  private async reconcileReplicas(app: ContainerApp, revision: Revision, count: number, log: (line: string) => void): Promise<void> {
    const current = (await this.replicas(app.name)).filter((replica) => replica.revision === revision.name);
    // Replicas that exited are replaced, as ACA does with unhealthy replicas.
    const dead = current.filter((replica) => replica.state !== 'running');
    if (dead.length) await this.remove(dead.map((replica) => replica.id));
    const alive = current.filter((replica) => replica.state === 'running').sort((a, b) => indexOf(a.name) - indexOf(b.name));
    if (alive.length > count) {
      const extra = alive.slice(count);
      log(`  removing ${extra.map((replica) => replica.name).join(', ')}`);
      await this.remove(extra.map((replica) => replica.id));
      return;
    }
    if (alive.length === count) return;
    const env = await this.resolveEnv(revision.template, app.name);
    const used = new Set(alive.map((replica) => indexOf(replica.name)));
    const started: string[] = [];
    for (let index = 1; started.length < count - alive.length; index += 1) {
      if (used.has(index)) continue;
      const name = `${revision.name}-${index}`;
      log(`  docker run ${name} (${revision.image})`);
      await this.docker.runDockerCli(['rm', '-f', name]).catch(() => undefined);
      const id = await this.docker.runDockerCli(this.runArgs(app, revision, name, env), { timeoutMs: 120_000 });
      started.push(id.slice(0, 12));
    }
    await this.waitRunning(started, log);
  }

  private runArgs(app: ContainerApp, revision: Revision, name: string, env: Array<[string, string]>): string[] {
    const { ingress, resources } = revision.template;
    return [
      'run',
      '-d',
      '--name',
      name,
      '--hostname',
      name,
      '--network',
      networkOf(app.environment),
      // Every replica answers to the app name inside the environment: http://<app>:<targetPort>.
      '--network-alias',
      app.name,
      '--restart',
      'unless-stopped',
      // The host's services (emulators, Buswatch MSI endpoint, Storage RBAC proxy) at host.docker.internal.
      '--add-host',
      'host.docker.internal:host-gateway',
      '--label',
      `${LABEL.app}=${app.name}`,
      '--label',
      `${LABEL.revision}=${revision.name}`,
      '--label',
      `${LABEL.env}=${app.environment}`,
      ...env.flatMap(([key, value]) => ['-e', `${key}=${value}`]),
      '-e',
      `CONTAINER_APP_NAME=${app.name}`,
      '-e',
      `CONTAINER_APP_REVISION=${revision.name}`,
      '-e',
      `CONTAINER_APP_REPLICA_NAME=${name}`,
      ...(resources.memoryMb ? ['--memory', `${resources.memoryMb}m`] : []),
      ...(resources.cpus ? ['--cpus', String(resources.cpus)] : []),
      // External ingress: each replica gets a loopback port; the ingress listener balances across them.
      ...(ingress.enabled && ingress.external ? ['-p', `127.0.0.1::${ingress.targetPort}`] : []),
      revision.image!,
    ];
  }

  private async waitRunning(ids: string[], log: (line: string) => void): Promise<void> {
    if (!ids.length) return;
    const deadline = Date.now() + this.hot.config.startTimeoutMs;
    let stable = 0;
    while (Date.now() < deadline) {
      const states = await this.inspect(ids);
      // A replica that exited, or that Docker already restarted (crash loop under --restart), failed.
      const failed = states.find((item) => item.state === 'exited' || item.state === 'dead' || item.state === 'restarting' || (item.restartCount ?? 0) > 0);
      if (failed) {
        const tail = await this.docker.runDockerCli(['logs', '--tail', '15', failed.id], { mergeStderr: true, timeoutMs: 15_000 }).catch(() => '');
        for (const line of tail.split(/\r?\n/).filter(Boolean)) log(`  ${failed.name} | ${line}`);
        const restarts = failed.restartCount ? ` after ${failed.restartCount} restart(s)` : '';
        throw new Error(`Replica ${failed.name} keeps exiting${restarts} (last exit code ${failed.exitCode ?? '?'})${failed.error ? `: ${failed.error}` : ''}. See the deploy log or the live console`);
      }
      // Every replica running, without restarts, for STABLE_CHECKS seconds: a JVM that fails while booting is caught.
      stable = states.length === ids.length && states.every((item) => item.state === 'running') ? stable + 1 : 0;
      if (stable >= STABLE_CHECKS) return;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(`The replicas were not running after ${Math.round(this.hot.config.startTimeoutMs / 1000)} s`);
  }

  private async remove(ids: string[]): Promise<void> {
    if (ids.length) await this.docker.runDockerCli(['rm', '-f', ...ids], { timeoutMs: 120_000 });
  }

  /** Replicas of one app (or of every app) as Docker reports them. */
  async replicas(app?: string): Promise<ReplicaInfo[]> {
    const ids = (await this.docker.runDockerCli(['ps', '-aq', '--no-trunc', '--filter', `label=${LABEL.app}${app ? `=${app}` : ''}`])).split(/\s+/).filter(Boolean);
    return this.inspect(ids);
  }

  private async inspect(ids: string[]): Promise<ReplicaInfo[]> {
    if (!ids.length) return [];
    const raw = JSON.parse(await this.docker.runDockerCli(['inspect', ...ids]).catch(() => '[]')) as DockerInspect[];
    return raw.map((item) => {
      const labels = item.Config?.Labels ?? {};
      const networks = Object.values(item.NetworkSettings?.Networks ?? {});
      const binding = Object.values(item.NetworkSettings?.Ports ?? {}).flat().find((port) => port?.HostPort);
      return {
        id: item.Id.slice(0, 12),
        name: item.Name.replace(/^\//, ''),
        app: labels[LABEL.app] ?? '',
        revision: labels[LABEL.revision] ?? '',
        state: item.State?.Status ?? 'unknown',
        status: describe(item.State),
        startedAt: item.State?.Running ? item.State.StartedAt : undefined,
        exitCode: item.State?.Running && !item.RestartCount ? undefined : item.State?.ExitCode,
        restartCount: item.RestartCount ?? 0,
        error: item.State?.Error || undefined,
        ip: networks[0]?.IPAddress || undefined,
        hostPort: binding?.HostPort ? Number(binding.HostPort) : undefined,
        image: item.Config?.Image ?? '',
      };
    });
  }

  /** CPU % and memory of running replicas, as `docker stats` computes them. */
  async stats(ids: string[]): Promise<Record<string, ReplicaStats>> {
    if (!ids.length) return {};
    const output = await this.docker.runDockerCli(['stats', '--no-stream', '--format', '{{json .}}', ...ids], { timeoutMs: 30_000 }).catch(() => '');
    const result: Record<string, ReplicaStats> = {};
    for (const line of output.split('\n').filter(Boolean)) {
      try {
        const row = JSON.parse(line) as { ID: string; CPUPerc: string; MemUsage: string };
        result[row.ID.slice(0, 12)] = { cpuPercent: Number.parseFloat(row.CPUPerc) || 0, memoryMb: toMb(row.MemUsage.split('/')[0] ?? '') };
      } catch {
        // A replica that stopped between ps and stats has no row.
      }
    }
    return result;
  }

  // ---------------------------------------------------------------- images, secrets and ports

  private async prepareImage(app: ContainerApp, revision: Revision, log: (line: string) => void): Promise<string> {
    const { template } = revision;
    if (template.source === 'project') return this.buildProject(app, revision, log);
    if (template.source === 'dockerfile') {
      const tag = `buswatch-aca/${app.name}:rev${String(revision.index).padStart(3, '0')}`;
      const context = template.context || dirname(template.dockerfile!);
      log(`  docker build -t ${tag} -f ${template.dockerfile} ${context}`);
      await this.stream(['build', '-t', tag, '-f', this.docker.dockerPath(template.dockerfile!), this.docker.dockerPath(context)], log, 'docker build');
      return tag;
    }
    const image = template.image!;
    const present = await this.docker.runDockerCli(['image', 'inspect', '--format', '{{.Id}}', image]).then(() => true, () => false);
    if (present) {
      log(`  ${image} is available locally`);
      return image;
    }
    log(`  docker pull ${image}`);
    await this.stream(['pull', image], log, 'docker pull');
    return image;
  }

  private projectFile(root: string, file: string): string {
    return isAbsolute(file) ? file : resolve(root, file);
  }

  /** Local project: pre-build on the host (mvnw, npm…), then docker build with the project as context. */
  private async buildProject(app: ContainerApp, revision: Revision, log: (line: string) => void): Promise<string> {
    const project = revision.template.project!;
    if (project.prebuild?.trim()) {
      log(`  $ ${project.prebuild}  (${project.path})`);
      const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: '0' };
      if (project.javaHome) {
        env.JAVA_HOME = project.javaHome;
        const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
        env[pathKey] = `${join(project.javaHome, 'bin')}${delimiter}${env[pathKey] ?? ''}`;
        log(`  JAVA_HOME=${project.javaHome}`);
      }
      await new Promise<void>((done, fail) => {
        const child = spawn(project.prebuild!, { cwd: project.path, env, shell: true });
        let tail = '';
        const onData = (chunk: Buffer) => {
          const text = chunk.toString('utf8');
          tail = (tail + text).slice(-1500);
          for (const line of text.split(/\r?\n/).filter((item) => item.trim())) log(`  ${line}`);
        };
        child.stdout?.on('data', onData);
        child.stderr?.on('data', onData);
        child.once('error', (error) => fail(new Error(`Pre-build could not start: ${error.message}`)));
        child.once('close', (code) => (code === 0 ? done() : fail(new Error(`Pre-build failed (exit ${code}): ${tail.trim().split('\n').pop() ?? ''}`))));
      });
    }
    let dockerfile = this.projectFile(project.path, project.dockerfile);
    let context = project.path;
    if (project.dockerfile.startsWith('@buswatch/')) {
      // Generated Dockerfiles live in .buswatch-data, never in the developer's repository. Their build context
      // is staged next to them with only the packaged app: the project's .dockerignore is written for the
      // project's own Dockerfile (e.g. one that copies only a native runner) and would hide target/.
      const dir = join(resolveDataDir(), 'container-apps', app.name);
      await mkdir(dir, { recursive: true });
      dockerfile = join(dir, 'Dockerfile');
      const localFiles = localFilesDir(project.path, project.envFile);
      await writeFile(dockerfile, generatedDockerfile(project.dockerfile, project.javaRelease, Boolean(localFiles)));
      log(`  generated Dockerfile (${project.dockerfile}) → ${dockerfile}`);
      context = join(dir, 'context');
      await rm(context, { recursive: true, force: true });
      const files = generatedContextFiles(project.dockerfile, project.path);
      for (const file of files) await cp(join(project.path, file), join(context, file), { recursive: true });
      log(`  build context: ${files.join(', ')} → ${context}`);
      if (localFiles) {
        await cp(join(project.path, localFiles), join(context, LOCAL_FILES_CONTEXT), { recursive: true });
        log(`  local files: ${localFiles}/ → ${LOCAL_FILES_IMAGE_PATH}/ in the image`);
      }
    }
    const tag = `buswatch-aca/${app.name}:rev${String(revision.index).padStart(3, '0')}`;
    log(`  docker build -t ${tag} -f ${dockerfile} ${context}`);
    await this.stream(['build', '-t', tag, '-f', this.docker.dockerPath(dockerfile), this.docker.dockerPath(context)], log, 'docker build');
    return tag;
  }

  private stream(args: string[], log: (line: string) => void, label: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = this.docker.spawnDockerCli(args);
      let tail = '';
      const onData = (chunk: Buffer) => {
        const text = chunk.toString('utf8').replace(/\0/g, '');
        tail = (tail + text).slice(-2000);
        for (const line of text.split(/\r?\n/).filter((item) => item.trim())) log(`  ${line}`);
      };
      child.stdout?.on('data', onData);
      child.stderr?.on('data', onData);
      child.once('error', (error) => reject(new Error(`${label}: ${error.message}`)));
      child.once('close', (code) => (code === 0 ? resolve() : reject(new Error(`${label} failed (exit ${code}): ${tail.trim().split('\n').pop() ?? ''}`))));
    });
  }

  /** Images in the local engine for the image autocomplete. */
  async images(): Promise<string[]> {
    const output = await this.docker.runDockerCli(['images', '--format', '{{.Repository}}:{{.Tag}}']);
    return [...new Set(output.split('\n').map((line) => line.trim()).filter((line) => line && !line.includes('<none>')))].sort();
  }

  /** Secret names in Key Vault (svc-vault), for secretRef. */
  async secrets(): Promise<string[]> {
    const response = await fetch(`${this.vaultBase()}/kv/secrets`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new BadRequestException(`Key Vault answered ${response.status}`);
    const body = (await response.json()) as { value: Array<{ id: string }> };
    return body.value.map((item) => decodeURIComponent(item.id.split('/kv/secrets/')[1] ?? '')).filter(Boolean);
  }

  private vaultBase(): string {
    return this.hot.config.vaultUrl.replace(/\/+$/, '');
  }

  /** Value of a Buswatch Key Vault secret (the vault name of an Azure URI is ignored locally). */
  private async secret(name: string, version: string | undefined, variable: string): Promise<string> {
    const response = await fetch(`${this.vaultBase()}/kv/secrets/${encodeURIComponent(name)}${version ? `/${encodeURIComponent(version)}` : ''}`, { signal: AbortSignal.timeout(5000) }).catch((error: Error) => {
      throw new Error(`Key Vault is not reachable at ${this.vaultBase()} (${error.message})`);
    });
    if (!response.ok) throw new Error(`Secret ${name} for ${variable}: Key Vault answered ${response.status}${response.status === 404 ? ' (create it in Key Vault)' : ''}`);
    return ((await response.json()) as { value: string }).value;
  }

  private async resolveEnv(template: RevisionTemplate, appName: string): Promise<Array<[string, string]>> {
    const values = new Map<string, string>();
    // The project's env and secrets files are re-read on every deploy (secrets over env); the portal wins over both.
    if (template.source === 'project' && template.project) {
      const { envFile, secretsFile } = template.project;
      const env = envFile ? parseEnvFile(await readFile(this.projectFile(template.project.path, envFile), 'utf8')) : [];
      const secrets = secretsFile ? parseEnvFile(await readFile(this.projectFile(template.project.path, secretsFile), 'utf8')) : [];
      // As in Azure Container Apps, the .secrets file defines the app's secrets (alias=<Key Vault reference>)
      // and the env file uses them with VAR=secretref:<alias>. An entry nobody references by alias is an
      // environment variable itself (VAR=<Key Vault reference>), as before.
      const aliases = new Map(secrets);
      const referenced = new Set(env.map(([, value]) => secretRefAlias(value)).filter((alias): alias is string => Boolean(alias)));
      for (const [key, value] of env) values.set(key, value);
      for (const [key, value] of secrets) if (!referenced.has(key)) values.set(key, value);
      for (const [key, value] of values) {
        const alias = secretRefAlias(value);
        if (!alias) continue;
        // An alias missing from the .secrets file is read from Buswatch Key Vault by that name.
        values.set(key, aliases.get(alias) ?? (await this.secret(alias, undefined, key)));
      }
    }
    // Managed identity like Azure Container Apps: IDENTITY_ENDPOINT / IDENTITY_HEADER (unless the app sets them).
    if (!values.has('IDENTITY_ENDPOINT') && !template.env.some((item) => item.name === 'IDENTITY_ENDPOINT')) for (const [key, value] of await this.identityEnv()) values.set(key, value);
    // OpenTelemetry to Buswatch Telemetry (OTLP/HTTP), unless the app exports somewhere reachable itself.
    for (const [key, value] of this.otlpEnv(values, template.env.map((item) => item.name), appName)) values.set(key, value);
    for (const variable of template.env) values.set(variable.name, variable.secretRef ? await this.secret(variable.secretRef, undefined, variable.name) : (variable.value ?? ''));
    // Key Vault references in the files or the portal (https://<vault>.vault.azure.net/secrets/<name>[/<version>]
    // or @Microsoft.KeyVault(...)), as Azure Container Apps resolves keyvaultref secrets.
    for (const [key, value] of values) {
      const reference = keyVaultReference(value);
      if (reference) values.set(key, await this.secret(reference.secret, reference.version, key));
    }
    return [...values.entries()];
  }

  /**
   * OTLP exporter settings pointing at Buswatch Telemetry (POST /v1/traces, /v1/logs on the backend). Skipped when the
   * portal sets an endpoint, or the env files set one that isn't localhost (inside a replica localhost is the
   * replica itself, where no collector runs). Both the OTEL_* and the Quarkus names are set. The endpoint is the app's
   * own route (/otlp/app/<name>), so Telemetry shows the app as the sender even without a service.name.
   */
  private otlpEnv(values: Map<string, string>, portal: string[], appName: string): Array<[string, string]> {
    const keys = ['OTEL_EXPORTER_OTLP_ENDPOINT', 'QUARKUS_OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_EXPORTER_OTLP_TRACES_ENDPOINT', 'QUARKUS_OTEL_EXPORTER_OTLP_TRACES_ENDPOINT'];
    if (keys.some((key) => portal.includes(key))) return [];
    if (keys.some((key) => values.has(key) && !/^\w+:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(values.get(key)!.trim()))) return [];
    const identity = this.hot.config.replicaIdentityEndpoint;
    const origin = identity ? new URL(identity).origin : `http://host.docker.internal:${new URL(this.hot.config.identityUrl).port || '80'}`;
    const endpoint = `${origin}/otlp/app/${encodeURIComponent(appName)}`;
    return [
      ['OTEL_EXPORTER_OTLP_ENDPOINT', endpoint],
      ['OTEL_EXPORTER_OTLP_PROTOCOL', 'http/protobuf'],
      ['QUARKUS_OTEL_EXPORTER_OTLP_ENDPOINT', endpoint],
      ['QUARKUS_OTEL_EXPORTER_OTLP_PROTOCOL', 'http/protobuf'],
      ['QUARKUS_OTEL_EXPORTER_OTLP_TRACES_PROTOCOL', 'http/protobuf'],
      ['QUARKUS_OTEL_EXPORTER_OTLP_LOGS_PROTOCOL', 'http/protobuf'],
      ...keys.slice(2).filter((key) => values.has(key)).map((key): [string, string] => [key, `${endpoint}/v1/traces`]),
    ];
  }

  /** IDENTITY_ENDPOINT / IDENTITY_HEADER for the replicas, or nothing when Identity & Gateway is not reachable. */
  private async identityEnv(): Promise<Array<[string, string]>> {
    const base = this.hot.config.identityUrl.replace(/\/+$/, '');
    try {
      const response = await fetch(`${base}/api/gateway/state`, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) return [];
      const { identityHeader } = (await response.json()) as { identityHeader?: string };
      if (!identityHeader) return [];
      const endpoint = this.hot.config.replicaIdentityEndpoint || `http://host.docker.internal:${new URL(base).port || '80'}/msi/token`;
      return [
        ['IDENTITY_ENDPOINT', endpoint],
        ['IDENTITY_HEADER', identityHeader],
      ];
    } catch {
      return [];
    }
  }

  private async freeIngressPort(app: ContainerApp): Promise<number> {
    const taken = new Set(this.state.apps.filter((other) => other.name !== app.name).map((other) => this.hostPortOf(other)));
    for (let port = this.hot.config.ingressPortStart; port < this.hot.config.ingressPortStart + 500; port += 1) {
      if (!taken.has(port) && (await portFree(port))) return port;
    }
    throw new Error('No free port for the ingress: set Exposed Host Port manually');
  }

  // ---------------------------------------------------------------- ingress

  async syncIngress(app: ContainerApp): Promise<void> {
    const port = this.hostPortOf(app);
    if (!port) return this.ingress.close(app.name);
    const replicas = (await this.replicas(app.name)).filter((replica) => replica.revision === app.activeRevision && replica.state === 'running' && replica.hostPort);
    await this.ingress.open(app.name, port, replicas.map((replica) => `${this.hot.config.upstreamHost}:${replica.hostPort}`));
  }

  private async syncAllIngress(): Promise<void> {
    for (const app of this.state.apps) await this.syncIngress(app);
  }

  // ---------------------------------------------------------------- workspace import

  async importState(dto: ImportStateDto): Promise<void> {
    const keep = new Set(dto.apps.map((app) => app.name));
    for (const app of this.state.apps.filter((item) => !keep.has(item.name))) await this.deleteApp(app.name);
    this.state.environments = dto.environments.map((item) => ({ name: item.name, createdAt: item.createdAt }));
    for (const environment of this.state.environments) await this.ensureNetwork(environment.name);
    this.state.apps = dto.apps.map((app) => ({
      name: app.name,
      environment: app.environment,
      replicas: app.replicas,
      activeRevision: app.activeRevision,
      revisions: app.revisions.map((revision) => ({ ...revision, status: revision.name === app.activeRevision ? 'provisioning' : 'ready' })) as Revision[],
      createdAt: app.createdAt,
      updatedAt: new Date().toISOString(),
    }));
    await this.persist();
    // Each app comes back on its active revision: pull or build on this machine, then its replicas.
    for (const app of this.state.apps) {
      const revision = this.activeRevision(app);
      if (revision) void this.exclusive(app.name, () => this.deploy(app, revision));
    }
    this.changed('');
  }
}

interface DockerInspect {
  Id: string;
  RestartCount?: number;
  Name: string;
  State?: { Status: string; Running: boolean; StartedAt: string; FinishedAt: string; ExitCode: number; Error: string; Restarting: boolean };
  Config?: { Image: string; Labels?: Record<string, string> };
  NetworkSettings?: { Networks?: Record<string, { IPAddress: string }>; Ports?: Record<string, Array<{ HostIp: string; HostPort: string }> | null> };
}

function indexOf(name: string): number {
  return Number(/-(\d+)$/.exec(name)?.[1] ?? 0);
}

function describe(state: DockerInspect['State']): string {
  if (!state) return 'unknown';
  if (state.Restarting) return `Restarting (exit ${state.ExitCode})`;
  if (state.Running) return 'Running';
  return `Exited (${state.ExitCode})`;
}

function toMb(value: string): number {
  const match = /([\d.]+)\s*([KMGT]?i?B)/i.exec(value.trim());
  if (!match) return 0;
  const factor: Record<string, number> = { B: 1 / 1024 ** 2, KIB: 1 / 1024, KB: 1 / 1024, MIB: 1, MB: 1, GIB: 1024, GB: 1024, TIB: 1024 ** 2, TB: 1024 ** 2 };
  return Math.round(Number(match[1]) * (factor[match[2].toUpperCase()] ?? 1) * 10) / 10;
}

function portFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

/** "secretref:<alias>" (Azure Container Apps env var bound to an app secret), or undefined. */
function secretRefAlias(value: string): string | undefined {
  return /^secretref:\s*([A-Za-z0-9._-]+)\s*$/i.exec(value)?.[1];
}
