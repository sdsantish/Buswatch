import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  HttpCode,
} from '@nestjs/common'
import { v4 as uuidv4 } from 'crypto'
import {
  CreateWebhookTemplateDto,
  DispatchWebhookDto,
} from '../dto/sandbox.dto'
import { HotConfigService } from '../services/hot-config.service'
import { WebhookDispatcherService } from '../services/webhook-dispatcher.service'
import { WebhookTemplate } from '../types'

@Controller('api/sandbox/webhooks')
export class WebhookController {
  constructor(
    private hotConfig: HotConfigService,
    private dispatcher: WebhookDispatcherService,
  ) {}

  @Post()
  async createWebhook(
    @Body() dto: CreateWebhookTemplateDto,
  ): Promise<WebhookTemplate> {
    const template: WebhookTemplate = {
      id: uuidv4().toString(),
      namespace: dto.namespace,
      name: dto.name,
      targetUrl: dto.targetUrl,
      method: dto.method as any,
      headers: dto.headers || {},
      payload: dto.payload || {},
      hmacSecret: dto.hmacSecret,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    return this.hotConfig.createWebhook(template)
  }

  @Get()
  async getWebhooks(): Promise<WebhookTemplate[]> {
    return this.hotConfig.getWebhooks()
  }

  @Get(':id')
  async getWebhook(@Param('id') id: string): Promise<WebhookTemplate> {
    const webhook = await this.hotConfig.getWebhook(id)
    if (!webhook) {
      throw new Error('Webhook not found')
    }
    return webhook
  }

  @Put(':id')
  async updateWebhook(
    @Param('id') id: string,
    @Body() updates: Partial<WebhookTemplate>,
  ): Promise<void> {
    await this.hotConfig.updateWebhook(id, updates)
  }

  @Delete(':id')
  async deleteWebhook(@Param('id') id: string): Promise<void> {
    await this.hotConfig.deleteWebhook(id)
  }

  @Post('dispatch')
  @HttpCode(200)
  async dispatchWebhook(
    @Body() dto: DispatchWebhookDto,
  ): Promise<{ statusCode: number; latencyMs: number; body: any; headers: Record<string, any> }> {
    const template = await this.hotConfig.getWebhook(dto.templateId)
    if (!template) {
      throw new Error('Webhook template not found')
    }
    return this.dispatcher.dispatchWebhook(template, dto.payloadOverrides)
  }
}
