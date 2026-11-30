import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  HttpCode,
  Res,
} from '@nestjs/common'
import { Response } from 'express'
import { v4 as uuidv4 } from 'crypto'
import {
  CreateMockEndpointDto,
  CreateMockScenarioDto,
  SetActiveScenarioDto,
} from '../dto/sandbox.dto'
import { HotConfigService } from '../services/hot-config.service'
import { MockRouterService } from '../services/mock-router.service'
import { MockEndpoint, MockScenario } from '../types'

@Controller('api/sandbox')
export class SandboxController {
  constructor(
    private hotConfig: HotConfigService,
    private mockRouter: MockRouterService,
  ) {}

  // Mock Endpoints Management
  @Post('endpoints')
  async createEndpoint(
    @Body() dto: CreateMockEndpointDto,
  ): Promise<MockEndpoint> {
    return this.mockRouter.createMockRoute(dto.namespace, dto.method, dto.path)
  }

  @Get('endpoints')
  async getEndpoints(): Promise<MockEndpoint[]> {
    return this.hotConfig.getEndpoints()
  }

  @Get('endpoints/:id')
  async getEndpoint(@Param('id') id: string): Promise<MockEndpoint> {
    const endpoint = await this.hotConfig.getEndpoint(id)
    if (!endpoint) {
      throw new Error('Endpoint not found')
    }
    return endpoint
  }

  @Delete('endpoints/:id')
  async deleteEndpoint(@Param('id') id: string): Promise<void> {
    await this.hotConfig.deleteEndpoint(id)
  }

  // Scenarios Management
  @Post('endpoints/:endpointId/scenarios')
  async addScenario(
    @Param('endpointId') endpointId: string,
    @Body() dto: CreateMockScenarioDto,
  ): Promise<MockScenario> {
    const scenario: MockScenario = {
      id: uuidv4().toString(),
      name: dto.name,
      statusCode: dto.statusCode,
      latencyMs: dto.latencyMs,
      responseHeaders: dto.responseHeaders || { 'Content-Type': 'application/json' },
      responseBody: dto.responseBody || {},
      isActive: false,
    }
    await this.hotConfig.addScenario(endpointId, scenario)
    return scenario
  }

  @Post('endpoints/:endpointId/scenarios/:scenarioId/activate')
  @HttpCode(200)
  async setActiveScenario(
    @Param('endpointId') endpointId: string,
    @Param('scenarioId') scenarioId: string,
  ): Promise<void> {
    await this.hotConfig.setActiveScenario(endpointId, scenarioId)
  }

  @Delete('endpoints/:endpointId/scenarios/:scenarioId')
  async deleteScenario(
    @Param('endpointId') endpointId: string,
    @Param('scenarioId') scenarioId: string,
  ): Promise<void> {
    await this.hotConfig.deleteScenario(endpointId, scenarioId)
  }

  // Traffic Logs
  @Get('traffic')
  async getTrafficLogs() {
    return this.hotConfig.getTrafficLogs()
  }

  @Delete('traffic')
  async clearTrafficLogs(): Promise<void> {
    await this.hotConfig.clearTrafficLogs()
  }

  // Status
  @Get('status')
  async getStatus() {
    const config = this.hotConfig.getConfig()
    return {
      status: 'running',
      version: '1.0.0',
      endpointCount: config.endpoints.length,
      webhookCount: config.webhooks.length,
      logCount: config.trafficLogs.length,
    }
  }
}
