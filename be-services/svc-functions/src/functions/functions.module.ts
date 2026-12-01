import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { FunctionsAdminService } from './functions-admin.service.js';
import { FunctionsConfigService } from './functions.config.js';
import { FunctionsController } from './functions.controller.js';
import { LocalAppsService } from './local-apps.service.js';

/** Dominio Functions: /api/functions/*. Lo montan svc-functions (:4003) y api-gateway. */
@Module({
  controllers: [FunctionsController, createConfigController('api/functions', FunctionsConfigService)],
  providers: [FunctionsConfigService, FunctionsAdminService, LocalAppsService],
})
export class FunctionsModule {}
