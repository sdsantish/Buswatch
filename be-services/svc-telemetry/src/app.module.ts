import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { TelemetryModule } from './index.js';

/** Proceso independiente de svc-telemetry (despliegue por separado). */
@Module({ imports: [SharedBackendModule, TelemetryModule] })
export class TelemetryAppModule {}
