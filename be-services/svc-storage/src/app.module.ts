import { Module } from '@nestjs/common';
import { SharedBackendModule } from '@buswatch/shared-backend';
import { StorageModule } from './index.js';

/** Proceso independiente de svc-storage (despliegue por separado). */
@Module({ imports: [SharedBackendModule, StorageModule] })
export class StorageAppModule {}
