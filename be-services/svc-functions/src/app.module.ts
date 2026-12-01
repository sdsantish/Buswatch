import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { FunctionsModule } from './index.js';

/** Proceso independiente de svc-functions (despliegue por separado). */
@Module({ imports: [SharedBackendModule, FunctionsModule] })
export class FunctionsAppModule {}
