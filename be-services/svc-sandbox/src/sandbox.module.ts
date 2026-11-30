import { Module, OnModuleInit } from '@nestjs/common'
import { HotConfigService } from './services/hot-config.service'
import { MockRouterService } from './services/mock-router.service'
import { WebhookDispatcherService } from './services/webhook-dispatcher.service'
import { SandboxController } from './controllers/sandbox.controller'
import { WebhookController } from './controllers/webhook.controller'

@Module({
  controllers: [SandboxController, WebhookController],
  providers: [HotConfigService, MockRouterService, WebhookDispatcherService],
  exports: [HotConfigService, MockRouterService, WebhookDispatcherService],
})
export class SandboxModule implements OnModuleInit {
  constructor(private hotConfig: HotConfigService, private mockRouter: MockRouterService) {}

  async onModuleInit() {
    await this.hotConfig.onModuleInit()
    await this.mockRouter.onModuleInit()
  }
}
