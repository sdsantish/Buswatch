import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { VaultAppModule } from './app.module.js';

await bootstrapService(VaultAppModule, { name: 'svc-vault', port: 4006 });
