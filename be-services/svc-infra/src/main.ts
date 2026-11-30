import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { InfraAppModule } from './app.module.js';

await bootstrapService(InfraAppModule, { name: 'svc-infra', port: 4009 });
