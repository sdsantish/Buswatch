import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { SandboxModule } from './index.js';

/** Proceso independiente de svc-sandbox (despliegue por separado). */
@Module({ imports: [SharedBackendModule, SandboxModule] })
export class SandboxAppModule {}
