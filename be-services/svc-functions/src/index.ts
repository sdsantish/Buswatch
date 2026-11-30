import { Module } from '@nestjs/common'
import { FunctionsController } from './functions.controller'
import { FunctionsAdminService } from './services/functions-admin.service'
import { HotConfigService } from './services/hot-config.service'
import { DockerOrchestratorService } from './services/docker-orchestrator.service'

@Module({
  controllers: [FunctionsController],
  providers: [FunctionsAdminService, HotConfigService, DockerOrchestratorService],
  exports: [FunctionsAdminService, HotConfigService, DockerOrchestratorService],
})
export class FunctionsModule {}
