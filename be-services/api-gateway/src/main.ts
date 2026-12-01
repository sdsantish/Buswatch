import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { TELEMETRY_INGEST_ROUTES } from '@buswatch/svc-telemetry';
import { GatewayAppModule } from './app.module.js';

await bootstrapService(GatewayAppModule, { name: 'api-gateway', port: 4000, rawBodyRoutes: TELEMETRY_INGEST_ROUTES });
