import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { ContainerAppsModule } from './index.js';

/** Proceso independiente de svc-container-apps (despliegue por separado). */
@Module({ imports: [SharedBackendModule, ContainerAppsModule] })
export class ContainerAppsAppModule {}
