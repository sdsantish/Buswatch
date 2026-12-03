import 'reflect-metadata';
import { bootstrapService } from '@buswatch/shared-backend';
import { ContainerAppsAppModule } from './app.module.js';

await bootstrapService(ContainerAppsAppModule, { name: 'svc-container-apps', port: 4010 });
