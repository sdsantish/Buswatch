import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { ContainerAppsConfigService } from './container-apps.config.js';
import { ContainerAppsController } from './container-apps.controller.js';
import { ContainerAppsLogsGateway } from './container-apps-logs.gateway.js';
import { ContainerAppsService } from './container-apps.service.js';
import { IngressService } from './ingress.service.js';

/** Azure Container Apps on the local Docker engine: /api/container-apps/*, ingress listeners and live logs. */
@Module({
  controllers: [ContainerAppsController, createConfigController('api/container-apps', ContainerAppsConfigService)],
  providers: [ContainerAppsConfigService, ContainerAppsService, IngressService, ContainerAppsLogsGateway],
})
export class ContainerAppsModule {}
