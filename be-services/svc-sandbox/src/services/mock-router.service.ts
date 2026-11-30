import { Injectable, NotFoundException } from '@nestjs/common'
import { v4 as uuidv4 } from 'crypto'
import axios from 'axios'
import { TrafficLog } from '../types'
import { HotConfigService } from './hot-config.service'

@Injectable()
export class MockRouterService {
  private routeHandlers: Map<string, any> = new Map()

  constructor(private hotConfig: HotConfigService) {}

  async onModuleInit() {
    await this.registerRoutes()
  }

  private async registerRoutes() {
    const endpoints = await this.hotConfig.getEndpoints()
    for (const endpoint of endpoints) {
      const key = `${endpoint.method}:/mock/${endpoint.namespace}${endpoint.path}`
      this.routeHandlers.set(key, endpoint)
    }
  }

  async createMockRoute(
    namespace: string,
    method: string,
    path: string,
  ): Promise<any> {
    const endpoint = await this.hotConfig.createMockEndpoint(namespace, method, path)
    const key = `${method}:/mock/${namespace}${path}`
    this.routeHandlers.set(key, endpoint)
    return endpoint
  }

  async handleInboundRequest(
    method: string,
    namespace: string,
    path: string,
    requestHeaders: Record<string, string>,
    requestBody: any,
  ): Promise<{ statusCode: number; headers: Record<string, string>; body: any }> {
    const endpoints = await this.hotConfig.getEndpoints()
    const endpoint = endpoints.find(
      (e) =>
        e.method === method &&
        e.namespace === namespace &&
        e.path === path,
    )

    if (!endpoint) {
      throw new NotFoundException(`Mock endpoint not found: ${method} /mock/${namespace}${path}`)
    }

    const scenario = endpoint.scenarios.find((s) => s.id === endpoint.activeScenarioId)
    if (!scenario) {
      throw new NotFoundException('Active scenario not found')
    }

    await new Promise((resolve) => setTimeout(resolve, scenario.latencyMs))

    const log: TrafficLog = {
      id: uuidv4().toString(),
      timestamp: new Date(),
      direction: 'inbound',
      namespace,
      method,
      path: `/mock/${namespace}${path}`,
      statusCode: scenario.statusCode,
      latencyMs: scenario.latencyMs,
      scenarioName: scenario.name,
      requestHeaders,
      requestBody,
      responseHeaders: scenario.responseHeaders,
      responseBody: scenario.responseBody,
    }

    await this.hotConfig.addTrafficLog(log)

    return {
      statusCode: scenario.statusCode,
      headers: scenario.responseHeaders,
      body: scenario.responseBody,
    }
  }

  async getRouteHandlers() {
    return Array.from(this.routeHandlers.entries())
  }
}
