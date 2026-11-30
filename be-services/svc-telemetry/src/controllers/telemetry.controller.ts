import { Controller, Post, Get, Delete, Body, Query, Res } from '@nestjs/common';
import { Response } from 'express';
import { TelemetryIngestService } from '../services/telemetry-ingest.service';
import { HotConfigService } from '../services/hot-config.service';
import { Envelope } from '../types';
import { TelemetryResponse, EventsResponse } from '../dto/telemetry.dto';

@Controller()
export class TelemetryController {
  constructor(
    private ingestService: TelemetryIngestService,
    private configService: HotConfigService
  ) {}

  /**
   * Azure Application Insights track endpoint (v2 format)
   * Accepts both JSON and GZIP-compressed NDJSON payloads
   */
  @Post('/v2/track')
  async trackV2(@Body() body: any): Promise<TelemetryResponse> {
    try {
      // Handle both single Envelope and array of Envelopes
      const envelopes = Array.isArray(body) ? body : [body];
      let ingested = 0;

      for (const envelope of envelopes) {
        const event = await this.ingestService.ingestEnvelope(envelope as Envelope);
        if (event) ingested++;
      }

      return {
        success: true,
        message: `Ingested ${ingested} telemetry events`,
        data: { count: ingested },
        timestamp: Date.now(),
      };
    } catch (error) {
      return {
        success: false,
        message: `Ingestion failed: ${(error as Error).message}`,
        timestamp: Date.now(),
      };
    }
  }

  /**
   * Alternative endpoint (also accepts /ai/v2/track)
   */
  @Post('/ai/v2/track')
  async trackAi(@Body() body: any): Promise<TelemetryResponse> {
    return this.trackV2(body);
  }

  /**
   * Get telemetry events with filtering
   */
  @Get('/api/telemetry/events')
  async getEvents(
    @Query('operationId') operationId?: string,
    @Query('roleName') roleName?: string,
    @Query('search') search?: string,
    @Query('limit') limit: number = 100,
    @Query('offset') offset: number = 0
  ): Promise<EventsResponse> {
    try {
      let events = this.ingestService.getEvents(limit + offset);

      if (operationId) {
        events = this.ingestService.getEventsByOperationId(operationId);
      } else if (roleName) {
        events = this.ingestService.getEventsByRoleName(roleName);
      } else if (search) {
        events = this.ingestService.searchEvents(search);
      }

      const paginated = events.slice(Math.max(0, events.length - offset - limit), events.length - offset);

      return {
        success: true,
        total: events.length,
        events: paginated,
        timestamp: Date.now(),
      } as EventsResponse;
    } catch (error) {
      return {
        success: false,
        message: (error as Error).message,
        total: 0,
        events: [],
        timestamp: Date.now(),
      } as EventsResponse;
    }
  }

  /**
   * Get telemetry status and metrics
   */
  @Get('/api/telemetry/status')
  async getStatus(): Promise<TelemetryResponse> {
    const status = this.ingestService.getStatus();
    return {
      success: true,
      data: status,
      timestamp: Date.now(),
    };
  }

  /**
   * Clear telemetry buffer
   */
  @Delete('/api/telemetry/events')
  async clearEvents(): Promise<TelemetryResponse> {
    await this.ingestService.clearBuffer();
    return {
      success: true,
      message: 'Telemetry buffer cleared',
      timestamp: Date.now(),
    };
  }

  /**
   * Get current configuration
   */
  @Get('/api/telemetry/config')
  async getConfig(): Promise<TelemetryResponse> {
    const config = this.configService.getConfig();
    return {
      success: true,
      data: config,
      timestamp: Date.now(),
    };
  }

  /**
   * Update configuration
   */
  @Post('/api/telemetry/config')
  async updateConfig(@Body() body: any): Promise<TelemetryResponse> {
    try {
      const updated = await this.configService.updateConfig(body);
      return {
        success: true,
        message: 'Configuration updated',
        data: updated,
        timestamp: Date.now(),
      };
    } catch (error) {
      return {
        success: false,
        message: (error as Error).message,
        timestamp: Date.now(),
      };
    }
  }

  /**
   * Generate Application Insights connection string
   */
  @Post('/api/telemetry/connection-string')
  async generateConnectionString(
    @Body() body: { host?: string; port?: number; instrumentationKey?: string }
  ): Promise<TelemetryResponse> {
    try {
      const { host = 'localhost', port = 4004, instrumentationKey = '00000000-0000-0000-0000-000000000000' } = body;
      const connStr = `InstrumentationKey=${instrumentationKey};IngestionEndpoint=http://${host}:${port}/`;
      await this.configService.setApplicationInsightsConnectionString(connStr);

      return {
        success: true,
        message: 'Connection string generated',
        data: { connectionString: connStr },
        timestamp: Date.now(),
      };
    } catch (error) {
      return {
        success: false,
        message: (error as Error).message,
        timestamp: Date.now(),
      };
    }
  }
}
