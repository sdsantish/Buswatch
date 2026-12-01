import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { PostgresAppModule } from './app.module.js';

await bootstrapService(PostgresAppModule, { name: 'svc-postgres', port: 4007 });
