import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { ServiceBusAppModule } from './app.module.js';

await bootstrapService(ServiceBusAppModule, { name: 'svc-service-bus', port: 4001 });
