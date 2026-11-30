import { Controller, Post, Body, Get } from '@nestjs/common'
import { FunctionsAdminService } from './services/functions-admin.service.js'
import { HotConfigService } from './services/hot-config.service.js'
import { DockerOrchestratorService } from './services/docker-orchestrator.service.js'
import type { FunctionHostConfig } from './services/functions.types.js'
import type { FunctionHostConfigFile } from './services/hot-config.service.js'

@Controller('api/functions')
export class FunctionsController {
  constructor(
    private readonly adminService: FunctionsAdminService,
    private readonly hotConfig: HotConfigService,
    private readonly dockerOrchestrator: DockerOrchestratorService,
  ) {}

  @Post('host-status')
  async getHostStatus(@Body() config: FunctionHostConfig) {
    return await this.adminService.getHostStatus(config)
  }

  @Post('functions')
  async getFunctions(@Body() config: FunctionHostConfig) {
    return await this.adminService.getFunctions(config)
  }

  @Post('invoke-timer')
  async invokeFunctionTimer(
    @Body() body: { host: string; port: number; functionName: string; masterKey?: string },
  ) {
    return await this.adminService.invokeFunctionTimer(
      { host: body.host, port: body.port, masterKey: body.masterKey },
      body.functionName,
    )
  }

  @Post('invoke-http')
  async invokeHttpFunction(
    @Body()
    body: {
      host: string
      port: number
      functionName: string
      method: string
      payload?: unknown
      masterKey?: string
    },
  ) {
    return await this.adminService.invokeHttpFunction(
      { host: body.host, port: body.port, masterKey: body.masterKey },
      body.functionName,
      body.method,
      body.payload,
    )
  }

  @Post('start-container')
  async startContainer(@Body() body: { dockerContainerName: string }) {
    return await this.dockerOrchestrator.ensureContainerRunning(body.dockerContainerName)
  }

  @Get('config')
  async getConfig() {
    return await this.hotConfig.loadConfig()
  }

  @Post('config/add')
  async addHost(
    @Body()
    body: Omit<FunctionHostConfigFile, 'id'>,
  ) {
    return await this.hotConfig.addHost(body)
  }

  @Post('config/update')
  async updateHost(
    @Body()
    body: { id: string; host: Partial<Omit<FunctionHostConfigFile, 'id'>> },
  ) {
    await this.hotConfig.updateHost(body.id, body.host)
    return { success: true }
  }

  @Post('config/delete')
  async deleteHost(@Body() body: { id: string }) {
    await this.hotConfig.deleteHost(body.id)
    return { success: true }
  }
}
