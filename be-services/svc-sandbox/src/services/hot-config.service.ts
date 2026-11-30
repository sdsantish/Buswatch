import { Injectable } from '@nestjs/common'
import { promises as fs } from 'fs'
import { join } from 'path'
import { v4 as uuidv4 } from 'crypto'
import {
  SandboxConfig,
  MockEndpoint,
  MockScenario,
  WebhookTemplate,
  TrafficLog,
} from '../types'

@Injectable()
export class HotConfigService {
  private config: SandboxConfig = {
    endpoints: [],
    webhooks: [],
    trafficLogs: [],
  }

  private configPath = join(process.cwd(), '.buswatch-data', 'sandbox.config.json')

  async onModuleInit() {
    await this.loadConfig()
  }

  private async loadConfig() {
    try {
      const data = await fs.readFile(this.configPath, 'utf-8')
      this.config = JSON.parse(data)
    } catch (err) {
      await this.saveConfig()
    }
  }

  private async saveConfig() {
    const dir = join(process.cwd(), '.buswatch-data')
    try {
      await fs.mkdir(dir, { recursive: true })
      await fs.writeFile(this.configPath, JSON.stringify(this.config, null, 2))
    } catch (err) {
      console.error('Failed to save sandbox config:', err)
    }
  }

  async createMockEndpoint(
    namespace: string,
    method: string,
    path: string,
  ): Promise<MockEndpoint> {
    const id = uuidv4().toString()
    const defaultScenario: MockScenario = {
      id: uuidv4().toString(),
      name: 'Default Success',
      statusCode: 200,
      latencyMs: 0,
      responseHeaders: { 'Content-Type': 'application/json' },
      responseBody: { status: 'ok' },
      isActive: true,
    }

    const endpoint: MockEndpoint = {
      id,
      namespace,
      method: method as any,
      path,
      activeScenarioId: defaultScenario.id,
      scenarios: [defaultScenario],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    this.config.endpoints.push(endpoint)
    await this.saveConfig()
    return endpoint
  }

  async addScenario(endpointId: string, scenario: MockScenario): Promise<void> {
    const endpoint = this.config.endpoints.find((e) => e.id === endpointId)
    if (endpoint) {
      endpoint.scenarios.push(scenario)
      endpoint.updatedAt = new Date().toISOString()
      await this.saveConfig()
    }
  }

  async setActiveScenario(endpointId: string, scenarioId: string): Promise<void> {
    const endpoint = this.config.endpoints.find((e) => e.id === endpointId)
    if (endpoint) {
      endpoint.activeScenarioId = scenarioId
      endpoint.updatedAt = new Date().toISOString()
      await this.saveConfig()
    }
  }

  async getEndpoints(): Promise<MockEndpoint[]> {
    return this.config.endpoints
  }

  async getEndpoint(id: string): Promise<MockEndpoint | undefined> {
    return this.config.endpoints.find((e) => e.id === id)
  }

  async deleteEndpoint(id: string): Promise<void> {
    this.config.endpoints = this.config.endpoints.filter((e) => e.id !== id)
    await this.saveConfig()
  }

  async deleteScenario(endpointId: string, scenarioId: string): Promise<void> {
    const endpoint = this.config.endpoints.find((e) => e.id === endpointId)
    if (endpoint && endpoint.scenarios.length > 1) {
      endpoint.scenarios = endpoint.scenarios.filter((s) => s.id !== scenarioId)
      await this.saveConfig()
    }
  }

  async createWebhook(template: WebhookTemplate): Promise<WebhookTemplate> {
    this.config.webhooks.push(template)
    await this.saveConfig()
    return template
  }

  async getWebhooks(): Promise<WebhookTemplate[]> {
    return this.config.webhooks
  }

  async getWebhook(id: string): Promise<WebhookTemplate | undefined> {
    return this.config.webhooks.find((w) => w.id === id)
  }

  async updateWebhook(id: string, updates: Partial<WebhookTemplate>): Promise<void> {
    const webhook = this.config.webhooks.find((w) => w.id === id)
    if (webhook) {
      Object.assign(webhook, updates, { updatedAt: new Date().toISOString() })
      await this.saveConfig()
    }
  }

  async deleteWebhook(id: string): Promise<void> {
    this.config.webhooks = this.config.webhooks.filter((w) => w.id !== id)
    await this.saveConfig()
  }

  async addTrafficLog(log: TrafficLog): Promise<void> {
    this.config.trafficLogs.push(log)
    if (this.config.trafficLogs.length > 1000) {
      this.config.trafficLogs = this.config.trafficLogs.slice(-1000)
    }
    await this.saveConfig()
  }

  async getTrafficLogs(): Promise<TrafficLog[]> {
    return this.config.trafficLogs
  }

  async clearTrafficLogs(): Promise<void> {
    this.config.trafficLogs = []
    await this.saveConfig()
  }

  getConfig(): SandboxConfig {
    return this.config
  }
}
