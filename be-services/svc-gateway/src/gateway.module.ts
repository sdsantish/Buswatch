import { Module, OnModuleInit, OnModuleDestroy } from '@nestjs/common'
import { HotConfigService } from './services/hot-config.service.js'
import { EntraIdService } from './services/entra-id.service.js'
import { ApimProxyService } from './services/apim-proxy.service.js'
import { EntraController } from './controllers/entra.controller.js'
import { GatewayController } from './controllers/gateway.controller.js'

@Module({
  controllers: [EntraController, GatewayController],
  providers: [HotConfigService, EntraIdService, ApimProxyService],
  exports: [HotConfigService, EntraIdService, ApimProxyService],
})
export class GatewayModule implements OnModuleInit, OnModuleDestroy {
  constructor(
    private hotConfigService: HotConfigService,
    private entraIdService: EntraIdService
  ) {}

  async onModuleInit() {
    await this.hotConfigService.initialize()
    await this.entraIdService.generateRsaKeyPair()
  }

  async onModuleDestroy() {
    // Cleanup if needed
  }
}
