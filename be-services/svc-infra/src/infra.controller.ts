import { Controller, Get, Post, Put, Param, Body } from '@nestjs/common'
import type { DockerContainerInfo, ContainerStatsInfo } from './services/infra.types.js'
import { InfraAdminService } from './services/infra-admin.service.js'
import { DockerOrchestratorService } from './services/docker-orchestrator.service.js'
import { HotConfigService } from './services/hot-config.service.js'

@Controller('/api/infra')
export class InfraController {
  constructor(
    private infraAdmin: InfraAdminService,
    private orchestrator: DockerOrchestratorService,
    private hotConfig: HotConfigService
  ) {}

  @Get('/status')
  async getStatus() {
    try {
      await this.orchestrator.getContainers()
      return { connected: true }
    } catch (error) {
      return {
        connected: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  @Get('/containers')
  async getContainers(): Promise<DockerContainerInfo[]> {
    return this.infraAdmin.getContainers()
  }

  @Get('/containers/:id/stats')
  async getContainerStats(@Param('id') id: string): Promise<ContainerStatsInfo> {
    return this.infraAdmin.getContainerStats(id)
  }

  @Get('/containers/:id/logs')
  async getContainerLogs(@Param('id') id: string) {
    return this.infraAdmin.getContainerLogs(id)
  }

  @Get('/containers/:id/inspect')
  async getContainerInspect(@Param('id') id: string) {
    return this.infraAdmin.getContainerInspect(id)
  }

  @Post('/containers/:id/:action')
  async containerAction(@Param('id') id: string, @Param('action') action: 'start' | 'stop' | 'restart') {
    switch (action) {
      case 'start':
        await this.orchestrator.startContainer(id)
        break
      case 'stop':
        await this.orchestrator.stopContainer(id)
        break
      case 'restart':
        await this.orchestrator.restartContainer(id)
        break
      default:
        throw new Error(`Unknown action: ${action}`)
    }
    return { success: true }
  }

  @Post('/ensure-service')
  async ensureService(@Body() options: Record<string, unknown>) {
    await this.orchestrator.ensureContainerRunning(options as any)
    return { success: true }
  }

  @Post('/compose-up')
  async composeUp(@Body() options: Record<string, unknown>) {
    await this.orchestrator.composeUp(options as any)
    return { success: true }
  }

  @Get('/config')
  async getConfig() {
    return this.hotConfig.getConfig()
  }

  @Put('/config')
  async updateConfig(@Body() config: Record<string, unknown>) {
    return this.hotConfig.updateConfig(config as any)
  }
}
