import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { FunctionsAppModule } from './app.module.js';

await bootstrapService(FunctionsAppModule, { name: 'svc-functions', port: 4003 });
