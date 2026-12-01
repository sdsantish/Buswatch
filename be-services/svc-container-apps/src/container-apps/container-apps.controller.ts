import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';
import { ContainerAppsService, type ContainerApp, type ReplicaInfo } from './container-apps.service.js';
import { APP_NAME, CreateAppDto, CreateEnvironmentDto, DetectProjectDto, ImportStateDto, RevisionTemplateDto, ScaleDto } from './container-apps.dto.js';
import { detectProject } from './project.js';
import { IngressService } from './ingress.service.js';

type AppStatus = 'running' | 'degraded' | 'scaled-to-0' | 'provisioning' | 'failed';

function checkName(name: string): string {
  if (!APP_NAME.test(name)) throw new BadRequestException(`Invalid name ${name}`);
  return name;
}

/** /api/container-apps: environments, apps, revisions, scale, ingress and the workspace state. */
@Controller('api/container-apps')
export class ContainerAppsController {
  constructor(
    private readonly apps: ContainerAppsService,
    private readonly ingress: IngressService,
    private readonly docker: DockerOrchestratorService,
  ) {}

  private summary(app: ContainerApp, replicas: ReplicaInfo[]) {
    const active = this.apps.activeRevision(app);
    const mine = replicas.filter((replica) => replica.app === app.name && replica.revision === app.activeRevision);
    const running = mine.filter((replica) => replica.state === 'running').length;
    const provisioning = this.apps.provisioningOf(app.name);
    const latest = app.revisions.at(-1);
    let status: AppStatus;
    if (provisioning || latest?.status === 'provisioning') status = 'provisioning';
    else if (!active) status = 'failed';
    else if (app.replicas === 0) status = 'scaled-to-0';
    else if (running === app.replicas) status = 'running';
    else if (running === 0) status = 'failed';
    else status = 'degraded';
    const ingress = active?.template.ingress;
    return {
      name: app.name,
      environment: app.environment,
      status,
      provisioning,
      activeRevision: app.activeRevision,
      latestRevision: latest ? { name: latest.name, status: latest.status, error: latest.error } : undefined,
      replicas: { desired: app.replicas, running },
      image: active?.image ?? active?.template.image,
      ingress: ingress?.enabled
        ? ingress.external
          ? { external: true, url: ingress.hostPort ? `http://localhost:${ingress.hostPort}` : undefined, targetPort: ingress.targetPort, ...this.ingress.info(app.name) }
          : { external: false, url: `http://${app.name}:${ingress.targetPort}`, targetPort: ingress.targetPort }
        : undefined,
      updatedAt: app.updatedAt,
    };
  }

  @Get()
  async list() {
    const replicas = await this.apps.replicas();
    return {
      environments: this.apps.definitions.environments.map((environment) => ({ ...environment, network: `buswatch-aca-${environment.name}`, apps: this.apps.definitions.apps.filter((app) => app.environment === environment.name).length })),
      apps: this.apps.definitions.apps.map((app) => this.summary(app, replicas)),
    };
  }

  @Get('status')
  async status() {
    try {
      const version = await this.docker.runDockerCli(['version', '--format', '{{.Server.Version}}'], { timeoutMs: 15_000 });
      return { status: 'up', docker: version };
    } catch (error) {
      return { status: 'down', detail: (error as Error).message };
    }
  }

  @Get('apps/:name')
  async detail(@Param('name') name: string) {
    const app = this.apps.find(checkName(name));
    const replicas = await this.apps.replicas(app.name);
    const stats = await this.apps.stats(replicas.filter((replica) => replica.state === 'running').map((replica) => replica.id));
    const withStats = replicas.map((replica) => ({ ...replica, stats: stats[replica.id] }));
    const active = withStats.filter((replica) => replica.revision === app.activeRevision);
    return {
      ...this.summary(app, replicas),
      totals: {
        cpuPercent: Math.round(active.reduce((sum, replica) => sum + (replica.stats?.cpuPercent ?? 0), 0) * 100) / 100,
        memoryMb: Math.round(active.reduce((sum, replica) => sum + (replica.stats?.memoryMb ?? 0), 0) * 10) / 10,
      },
      revisions: [...app.revisions].reverse().map((revision) => ({
        ...revision,
        active: revision.name === app.activeRevision,
        replicas: replicas.filter((replica) => replica.revision === revision.name && replica.state === 'running').length,
      })),
      containers: withStats,
      deployLog: this.apps.deployLog(app.name),
    };
  }

  @Post('environments')
  createEnvironment(@Body() dto: CreateEnvironmentDto) {
    return this.apps.createEnvironment(dto.name);
  }

  @Delete('environments/:name')
  @HttpCode(204)
  async deleteEnvironment(@Param('name') name: string) {
    await this.apps.deleteEnvironment(checkName(name));
  }

  @Post('apps')
  async create(@Body() dto: CreateAppDto) {
    const app = await this.apps.createApp(dto);
    return this.summary(app, []);
  }

  @Post('apps/:name/revisions')
  createRevision(@Param('name') name: string, @Body() dto: RevisionTemplateDto) {
    return this.apps.createRevision(checkName(name), dto);
  }

  @Post('apps/:name/revisions/:revision/activate')
  @HttpCode(200)
  activate(@Param('name') name: string, @Param('revision') revision: string) {
    return this.apps.activate(checkName(name), revision);
  }

  @Post('apps/:name/scale')
  @HttpCode(200)
  async scale(@Param('name') name: string, @Body() dto: ScaleDto) {
    const app = await this.apps.scale(checkName(name), dto.replicas);
    return this.summary(app, await this.apps.replicas(app.name));
  }

  @Post('apps/:name/restart')
  @HttpCode(200)
  async restart(@Param('name') name: string) {
    await this.apps.restart(checkName(name));
    return { ok: true };
  }

  @Delete('apps/:name')
  @HttpCode(204)
  async remove(@Param('name') name: string) {
    await this.apps.deleteApp(checkName(name));
  }

  /** Local project: Dockerfiles, generated options, pre-build, port, env files and a matching JDK. */
  @Post('detect')
  @HttpCode(200)
  detect(@Body() dto: DetectProjectDto) {
    try {
      return detectProject(dto.path);
    } catch (error) {
      throw new BadRequestException((error as Error).message);
    }
  }

  @Get('images')
  images() {
    return this.apps.images();
  }

  @Get('secrets')
  secrets() {
    return this.apps.secrets();
  }

  /** Workspace export: environments and app definitions with their revision history. */
  @Get('state')
  state() {
    const { environments, apps } = this.apps.definitions;
    return {
      environments,
      apps: apps.map(({ name, environment, replicas, activeRevision, revisions, createdAt }) => ({
        name,
        environment,
        replicas,
        activeRevision,
        createdAt,
        revisions: revisions.filter((revision) => revision.status !== 'failed' || revision.name === activeRevision).map(({ name: revisionName, index, template, createdAt: at }) => ({ name: revisionName, index, template, createdAt: at })),
      })),
    };
  }

  @Put('state')
  async importState(@Body() dto: ImportStateDto) {
    await this.apps.importState(dto);
    return this.list();
  }
}
