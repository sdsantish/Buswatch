import { Module } from '@nestjs/common'
import { InfraController } from './infra.controller.js'
import { InfraAdminService } from './services/infra-admin.service.js'
import { DockerOrchestratorService } from './services/docker-orchestrator.service.js'
import { HotConfigService } from './services/hot-config.service.js'

@Module({
  imports: [],
  controllers: [InfraController],
  providers: [InfraAdminService, DockerOrchestratorService, HotConfigService],
  exports: [InfraAdminService, DockerOrchestratorService, HotConfigService],
})
export class InfraModule {}
