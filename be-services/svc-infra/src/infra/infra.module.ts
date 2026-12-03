import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { InfraConfigService } from './infra.config.js';
import { InfraController } from './infra.controller.js';
import { DockerMonitorService } from './docker-monitor.service.js';
import { InfraService } from './infra.service.js';

/** Dominio Infra: Docker y ensure-service para todos los módulos. /api/infra/*. Lo montan svc-infra (:4009) y api-gateway. */
@Module({
  controllers: [InfraController, createConfigController('api/infra', InfraConfigService)],
  providers: [InfraConfigService, InfraService, DockerMonitorService],
})
export class InfraModule {}
