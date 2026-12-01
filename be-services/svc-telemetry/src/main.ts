import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { TelemetryAppModule } from './app.module.js';
import { TELEMETRY_INGEST_ROUTES } from './index.js';

await bootstrapService(TelemetryAppModule, { name: 'svc-telemetry', port: 4004, rawBodyRoutes: TELEMETRY_INGEST_ROUTES });
