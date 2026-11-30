import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { GatewayAppModule } from './app.module.js';

await bootstrapService(GatewayAppModule, { name: 'api-gateway', port: 4000 });
