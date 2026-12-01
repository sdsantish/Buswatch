import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { ApimController } from './apim.controller.js';
import { EntraController } from './entra.controller.js';
import { EntraService } from './entra.service.js';
import { GatewayConfigService } from './gateway.config.js';
import { GatewayAdminController } from './gateway.controller.js';
import { GatewayLogService } from './gateway-log.service.js';
import { GatewayStateService } from './gateway-state.service.js';

/** Entra ID local (/entra/{tenant}/...), APIM local (/apim/{prefix}/...) y su administración (/api/gateway/*). */
@Module({
  controllers: [EntraController, ApimController, GatewayAdminController, createConfigController('api/gateway', GatewayConfigService)],
  providers: [GatewayConfigService, GatewayStateService, GatewayLogService, EntraService],
})
export class GatewayModule {}
