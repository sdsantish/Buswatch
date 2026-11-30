import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { ServiceBusModule } from './index.js';

/** Proceso independiente de svc-service-bus (despliegue por separado). */
@Module({ imports: [SharedBackendModule, ServiceBusModule] })
export class ServiceBusAppModule {}
