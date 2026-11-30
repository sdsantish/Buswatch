import { Controller, Get, Post, Put, Patch, Delete, Body, Param, Query, Res } from '@nestjs/common'
import { Response } from 'express'
import { HotConfigService } from '../services/hot-config.service.js'
import { VaultExporterService } from '../services/vault-exporter.service.js'
import { CreateVaultItemDto, UpdateVaultItemDto } from '../dto/vault.dto.js'

@Controller('api/vault')
export class VaultController {
  constructor(
    private hotConfig: HotConfigService,
    private exporter: VaultExporterService
  ) {}

  @Get('kv/items')
  async getItems() {
    return this.hotConfig.getItems()
  }

  @Get('kv/items/:id')
  async getItem(@Param('id') id: string) {
    const item = await this.hotConfig.getItem(id)
    if (!item) {
      return { error: 'Not found' }
    }
    return item
  }

  @Post('kv/items')
  async createItem(@Body() dto: CreateVaultItemDto) {
    return this.hotConfig.createItem(dto)
  }

  @Put('kv/items/:id')
  async updateItem(@Param('id') id: string, @Body() dto: UpdateVaultItemDto) {
    const item = await this.hotConfig.updateItem(id, dto)
    if (!item) {
      return { error: 'Not found' }
    }
    return item
  }

  @Patch('kv/items/:id/toggle')
  async toggleItem(@Param('id') id: string) {
    const item = await this.hotConfig.toggleItem(id)
    if (!item) {
      return { error: 'Not found' }
    }
    return item
  }

  @Delete('kv/items/:id')
  async deleteItem(@Param('id') id: string) {
    const deleted = await this.hotConfig.deleteItem(id)
    return { deleted }
  }

  @Post('generate-secret')
  generateSecret() {
    return { secret: this.hotConfig.generateSecret() }
  }

  @Get('export/:format')
  async exportConfig(
    @Param('format') format: 'env' | 'json' | 'yaml',
    @Query('label') label: string | undefined,
    @Res() res: Response
  ) {
    const items = await this.hotConfig.getItems()

    let content: string
    let contentType: string
    let filename: string

    switch (format) {
      case 'env':
        content = this.exporter.exportToEnv(items, label)
        contentType = 'text/plain'
        filename = 'vault.env'
        break
      case 'json':
        content = this.exporter.exportToJson(items, label)
        contentType = 'application/json'
        filename = 'vault.json'
        break
      case 'yaml':
        content = this.exporter.exportToYaml(items, label)
        contentType = 'text/x-yaml'
        filename = 'vault.yaml'
        break
      default:
        return res.status(400).json({ error: 'Invalid format' })
    }

    res.set('Content-Type', contentType)
    res.set('Content-Disposition', `attachment; filename="${filename}"`)
    res.send(content)
  }

  @Get('kv/secrets/:name')
  async getAzureSecret(@Param('name') name: string, @Query('label') label?: string) {
    const items = await this.hotConfig.getItems()
    let item = items.find(
      (i) => i.key === name && (!label || i.label === label) && !i.isFeatureFlag
    )

    if (!item) {
      item = items.find((i) => i.key === name && !i.isFeatureFlag)
    }

    if (!item) {
      return { error: 'Secret not found' }
    }

    return {
      value: item.value,
      id: item.id,
      attributes: {
        enabled: item.enabled,
        updated: item.updated,
      },
    }
  }

  @Get('appconfig/kv/:key')
  async getAppConfigFlag(@Param('key') key: string, @Query('label') label?: string) {
    const items = await this.hotConfig.getItems()
    let item = items.find((i) => i.key === key && (!label || i.label === label) && i.isFeatureFlag)

    if (!item) {
      item = items.find((i) => i.key === key && i.isFeatureFlag)
    }

    if (!item) {
      return { error: 'Feature flag not found' }
    }

    return {
      id: item.id,
      enabled: item.enabled,
      description: item.description,
    }
  }

  @Post('export/local-settings')
  async exportLocalSettings(@Query('label') label?: string, @Res() res: Response) {
    const items = await this.hotConfig.getItems()
    const content = this.exporter.exportLocalSettings(items, label)

    res.set('Content-Type', 'application/json')
    res.set('Content-Disposition', 'attachment; filename="local.settings.json"')
    res.send(content)
  }

  @Post('export/application-yaml')
  async exportApplicationYaml(@Query('label') label?: string, @Res() res: Response) {
    const items = await this.hotConfig.getItems()
    const content = this.exporter.exportApplicationYaml(items, label)

    res.set('Content-Type', 'text/x-yaml')
    res.set('Content-Disposition', 'attachment; filename="application-local.yml"')
    res.send(content)
  }
}
