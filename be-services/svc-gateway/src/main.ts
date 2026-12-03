import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { GatewayAppModule } from './app.module.js';
import { GATEWAY_RAW_ROUTES } from './index.js';

await bootstrapService(GatewayAppModule, { name: 'svc-gateway', port: 4005, rawBodyRoutes: GATEWAY_RAW_ROUTES });
