import { Module } from '@nestjs/common'
import { FunctionsController } from './functions.controller.js'
import { FunctionsAdminService } from './services/functions-admin.service.js'
import { HotConfigService } from './services/hot-config.service.js'
import { DockerOrchestratorService } from './services/docker-orchestrator.service.js'

@Module({
  controllers: [FunctionsController],
  providers: [FunctionsAdminService, HotConfigService, DockerOrchestratorService],
  exports: [FunctionsAdminService, HotConfigService, DockerOrchestratorService],
})
export class FunctionsModule {}
