import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { GatewayModule } from './index.js';

/** Proceso independiente de svc-gateway (despliegue por separado). */
@Module({ imports: [SharedBackendModule, GatewayModule] })
export class GatewayAppModule {}
