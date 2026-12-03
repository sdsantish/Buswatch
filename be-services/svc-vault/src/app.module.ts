import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { VaultModule } from './index.js';

/** Proceso independiente de svc-vault (despliegue por separado). */
@Module({ imports: [SharedBackendModule, VaultModule] })
export class VaultAppModule {}
