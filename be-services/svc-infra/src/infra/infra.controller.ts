import { Body, Controller, Get, HttpCode, Post, ServiceUnavailableException } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';
import { ComposeUpDto, EnsureServiceDto } from './infra.dto.js';
import { InfraService } from './infra.service.js';

@Controller('api/infra')
export class InfraController {
  constructor(
    private readonly docker: DockerOrchestratorService,
    private readonly infra: InfraService,
  ) {}

  /** Daemon de Docker: endpoint efectivo, si responde, versión y número de contenedores. */
  @Get('docker')
  status() {
    return this.docker.status();
  }

  @Get('containers')
  async containers() {
    try {
      return await this.docker.listContainers();
    } catch (error) {
      throw new ServiceUnavailableException(`Docker is not reachable at ${this.docker.endpoint()}: ${String(error)}`);
    }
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
