import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { PostgresModule } from './index.js';

/** Proceso independiente de svc-postgres (despliegue por separado). */
@Module({ imports: [SharedBackendModule, PostgresModule] })
export class PostgresAppModule {}
