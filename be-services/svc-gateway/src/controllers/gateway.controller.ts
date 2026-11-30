import { Controller, Get, Post, Delete, Body, Param, Query, HttpException, HttpStatus } from '@nestjs/common'
import { HotConfigService } from '../services/hot-config.service.js'
import { EntraIdService } from '../services/entra-id.service.js'
import { ApimProxyService } from '../services/apim-proxy.service.js'
import type { AppRegistration, ApiRoute, SubscriptionKey } from '../types.js'
import { RegisterAppDto, CreateApiRouteDto, CreateSubscriptionKeyDto } from '../dto/gateway.dto.js'

@Controller('api/gateway')
export class GatewayController {
  constructor(
    private hotConfig: HotConfigService,
    private entraIdService: EntraIdService,
    private apimProxy: ApimProxyService
  ) {}

  // App Registrations
  @Get('apps')
  getApps(): AppRegistration[] {
    return this.hotConfig.getConfig().appRegistrations
  }

  @Post('apps')
  async registerApp(@Body() dto: RegisterAppDto): Promise<AppRegistration> {
    try {
      return await this.hotConfig.registerApp(dto.name, dto.ttlMinutes, dto.appRoles)
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Failed to register app',
        HttpStatus.BAD_REQUEST
      )
    }
  }

  @Delete('apps/:appId')
  async deleteApp(@Param('appId') appId: string): Promise<{ success: boolean }> {
    try {
      await this.hotConfig.deleteApp(appId)
      return { success: true }
    } catch (err) {
      throw new HttpException('Failed to delete app', HttpStatus.BAD_REQUEST)
    }
  }

  // API Routes
  @Get('routes')
  getRoutes(): ApiRoute[] {
    return this.hotConfig.getConfig().apiRoutes
  }

  @Post('routes')
  async createRoute(@Body() dto: CreateApiRouteDto): Promise<ApiRoute> {
    try {
      return await this.hotConfig.createApiRoute(dto)
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Failed to create route',
        HttpStatus.BAD_REQUEST
      )
    }
  }

  @Delete('routes/:routeId')
  async deleteRoute(@Param('routeId') routeId: string): Promise<{ success: boolean }> {
    try {
      await this.hotConfig.deleteApiRoute(routeId)
      return { success: true }
    } catch (err) {
      throw new HttpException('Failed to delete route', HttpStatus.BAD_REQUEST)
    }
  }

  // Subscription Keys
  @Get('subscriptions')
  getSubscriptionKeys(): SubscriptionKey[] {
    return this.hotConfig.getConfig().subscriptionKeys
  }

  @Post('subscriptions')
  async createSubscriptionKey(@Body() dto: CreateSubscriptionKeyDto): Promise<SubscriptionKey> {
    try {
      return await this.hotConfig.createSubscriptionKey(dto.apiRouteId, dto.expiresInDays)
    } catch (err) {
      throw new HttpException(
        err instanceof Error ? err.message : 'Failed to create subscription key',
        HttpStatus.BAD_REQUEST
      )
    }
  }

  @Delete('subscriptions/:keyId')
  async revokeSubscriptionKey(@Param('keyId') keyId: string): Promise<{ success: boolean }> {
    try {
      await this.hotConfig.revokeSubscriptionKey(keyId)
      return { success: true }
    } catch (err) {
      throw new HttpException('Failed to revoke key', HttpStatus.BAD_REQUEST)
    }
  }

  // Events / Audit Log
  @Get('events')
  getEvents(@Query('limit') limit?: string): any[] {
    const tokenEvents = this.entraIdService.getEvents(limit ? parseInt(limit, 10) : 100)
    const proxyEvents = this.apimProxy.getEvents(limit ? parseInt(limit, 10) : 100)
    return [...tokenEvents, ...proxyEvents].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    )
  }

  @Post('events/clear')
  clearEvents(): { success: boolean } {
    this.entraIdService.clearEvents()
    this.apimProxy.clearEvents()
    return { success: true }
  }

  // Status
  @Get('status')
  getStatus() {
    const config = this.hotConfig.getConfig()
    return {
      healthy: true,
      appCount: config.appRegistrations.length,
      routeCount: config.apiRoutes.length,
      keyCount: config.subscriptionKeys.length,
      eventCount: this.entraIdService.getEvents(1000).length + this.apimProxy.getEvents(1000).length,
    }
  }
}
