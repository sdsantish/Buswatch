import { Body, Controller, DefaultValuePipe, Get, HttpCode, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';
import { DockerMonitorService } from './docker-monitor.service.js';
import { ComposeUpDto, EnsureServiceDto } from './infra.dto.js';
import { InfraService } from './infra.service.js';

const CONTAINER_ID = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const ACTIONS = ['start', 'stop', 'restart'] as const;

function containerId(id: string): string {
  if (!CONTAINER_ID.test(id)) throw new BadRequestException('Invalid container id or name');
  return id;
}

@Controller('api/infra')
export class InfraController {
  constructor(
    private readonly docker: DockerOrchestratorService,
    private readonly monitor: DockerMonitorService,
    private readonly infra: InfraService,
  ) {}

  /** Daemon: si responde, por qué vía (API de dockerode o CLI), versión y endpoint configurado. */
  @Get('docker')
  status() {
    return this.monitor.daemon();
  }

  /** Todos los contenedores (all: true) con su stack de Compose, puertos y salud. */
  @Get('containers')
  containers() {
    return this.monitor.containers();
  }

  /** CPU y memoria de los contenedores en ejecución. */
  @Get('stats')
  stats() {
    return this.monitor.stats();
  }

  @Get('containers/:id/logs')
  logs(@Param('id') id: string, @Query('tail', new DefaultValuePipe(200), ParseIntPipe) tail: number) {
    return this.monitor.logs(containerId(id), Math.min(Math.max(tail, 1), 5000));
  }

  @Get('containers/:id/inspect')
  inspect(@Param('id') id: string) {
    return this.monitor.inspect(containerId(id));
  }

  @Post('containers/:id/:action')
  @HttpCode(200)
  action(@Param('id') id: string, @Param('action') action: string) {
    if (!ACTIONS.includes(action as (typeof ACTIONS)[number])) throw new BadRequestException(`Action must be one of ${ACTIONS.join(', ')}`);
    return this.docker.containerAction(containerId(id), action as (typeof ACTIONS)[number]);
  }

  /**
   * Levanta en segundo plano la infraestructura de un módulo ({ service: 'service-bus' | 'storage' })
   * o un contenedor arbitrario ({ container: {...} }). El progreso llega por la sala "infra".
   */
  @Post('ensure-service')
  @HttpCode(200)
  ensureService(@Body() request: EnsureServiceDto) {
    return request.service ? this.infra.ensurePreset(request.service) : this.infra.ensureCustom(request.container!);
  }

  @Post('compose-up')
  @HttpCode(200)
  composeUp(@Body() request: ComposeUpDto) {
    return this.docker.composeUp(request.composeFilePath, request.serviceName);
  }
}
