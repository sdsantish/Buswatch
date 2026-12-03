import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { StorageAppModule } from './app.module.js';

await bootstrapService(StorageAppModule, { name: 'svc-storage', port: 4002 });
