import { Module, OnModuleInit } from '@nestjs/common'
import { HotConfigService } from './services/hot-config.service.js'
import { VaultExporterService } from './services/vault-exporter.service.js'
import { VaultController } from './controllers/vault.controller.js'

@Module({
  controllers: [VaultController],
  providers: [HotConfigService, VaultExporterService],
  exports: [HotConfigService, VaultExporterService],
})
export class VaultModule implements OnModuleInit {
  constructor(private hotConfig: HotConfigService) {}

  async onModuleInit() {
    await this.hotConfig.initialize()
  }
}
