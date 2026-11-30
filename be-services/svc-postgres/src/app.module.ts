import { Module, OnModuleInit, OnModuleDestroy } from '@nestjs/common'
import { HotConfigService } from './services/hot-config.service.js'
import { PostgresQueryService } from './services/postgres-query.service.js'
import { PostgresController } from './controllers/postgres.controller.js'

@Module({
  controllers: [PostgresController],
  providers: [HotConfigService, PostgresQueryService],
  exports: [HotConfigService, PostgresQueryService],
})
export class PostgresAppModule implements OnModuleInit, OnModuleDestroy {
  constructor(
    private hotConfigService: HotConfigService,
    private queryService: PostgresQueryService
  ) {}

  async onModuleInit() {
    await this.hotConfigService.initialize()
    const config = this.hotConfigService.getConfig()
    await this.queryService.initializePool(config)
  }

  async onModuleDestroy() {
    await this.queryService.close()
  }
}
