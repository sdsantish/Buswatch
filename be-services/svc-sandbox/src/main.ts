import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { SandboxAppModule } from './app.module.js';
import { SANDBOX_RAW_ROUTES } from './index.js';

await bootstrapService(SandboxAppModule, { name: 'svc-sandbox', port: 4008, rawBodyRoutes: SANDBOX_RAW_ROUTES });
