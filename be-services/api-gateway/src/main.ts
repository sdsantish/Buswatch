import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { GATEWAY_RAW_ROUTES } from '@buswatch/svc-gateway';
import { SANDBOX_RAW_ROUTES } from '@buswatch/svc-sandbox';
import { TELEMETRY_INGEST_ROUTES } from '@buswatch/svc-telemetry';
import { GatewayAppModule } from './app.module.js';

await bootstrapService(GatewayAppModule, { name: 'api-gateway', port: 4000, rawBodyRoutes: [...TELEMETRY_INGEST_ROUTES, ...GATEWAY_RAW_ROUTES, ...SANDBOX_RAW_ROUTES] });
