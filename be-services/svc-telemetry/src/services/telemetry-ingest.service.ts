import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { DataType, Envelope, SeverityLevel, TelemetryEvent, TelemetryStatus } from '../types';
import { HotConfigService } from './hot-config.service';

@Injectable()
export class TelemetryIngestService {
  private buffer: TelemetryEvent[] = [];
  private bufferIndex = 0;
  private indexByOperationId: Map<string, TelemetryEvent[]> = new Map();
  private indexByRoleName: Map<string, TelemetryEvent[]> = new Map();
  private indexByDataType: Map<DataType, TelemetryEvent[]> = new Map();
  private eventsByType: Record<DataType, number> = {} as Record<DataType, number>;
  private eventsByService: Record<string, number> = {};
  private eventsBySeverity: Record<SeverityLevel, number> = {};
  private lastEventTime: number = 0;

  constructor(private hotConfigService: HotConfigService) {
    this.initializeBuffer();
  }

  private initializeBuffer(): void {
    const size = this.hotConfigService.getRingBufferSize();
    this.buffer = new Array(size).fill(null);
    Object.values(DataType).forEach(type => (this.eventsByType[type as DataType] = 0));
  }

  async ingestEnvelope(envelope: Envelope): Promise<TelemetryEvent | null> {
    // Check exclusion filters
    const excludeFilter = this.hotConfigService.getExcludeFilter();
    const excludeServices = this.hotConfigService.getExcludeServices();

    const roleName = envelope.tags['ai.cloud.roleName'];
    const baseData = envelope.data.baseData;

    // Check if should exclude by service
    if (roleName && excludeServices.includes(roleName)) {
      return null;
    }

    // Check if should exclude by message content
    if (excludeFilter.length > 0) {
      const messageContent = JSON.stringify(baseData).toLowerCase();
      if (excludeFilter.some(filter => messageContent.includes(filter.toLowerCase()))) {
        return null;
      }
    }

    // Parse telemetry event
    const event: TelemetryEvent = {
      id: crypto.randomUUID(),
      timestamp: new Date(envelope.time).getTime(),
      envelope,
      dataType: this.parseDataType(envelope.name),
      operationId: envelope.tags['ai.operation.id'],
      operationName: envelope.tags['ai.operation.name'],
      operationParentId: envelope.tags['ai.operation.parentId'],
      roleName,
      roleInstance: envelope.tags['ai.cloud.roleInstance'],
      properties: baseData.properties,
    };

    // Parse data-type-specific fields
    this.parseDataTypeFields(event, baseData);

    // Add to buffer (circular)
    const size = this.hotConfigService.getRingBufferSize();
    this.buffer[this.bufferIndex] = event;
    this.bufferIndex = (this.bufferIndex + 1) % size;

    // Update indices
    if (event.operationId) {
      if (!this.indexByOperationId.has(event.operationId)) {
        this.indexByOperationId.set(event.operationId, []);
      }
      this.indexByOperationId.get(event.operationId)!.push(event);
    }

    if (event.roleName) {
      if (!this.indexByRoleName.has(event.roleName)) {
        this.indexByRoleName.set(event.roleName, []);
      }
      this.indexByRoleName.get(event.roleName)!.push(event);
      this.eventsByService[event.roleName] = (this.eventsByService[event.roleName] || 0) + 1;
    }

    if (!this.indexByDataType.has(event.dataType)) {
      this.indexByDataType.set(event.dataType, []);
    }
    this.indexByDataType.get(event.dataType)!.push(event);
    this.eventsByType[event.dataType] = (this.eventsByType[event.dataType] || 0) + 1;

    if (event.severity !== undefined) {
      this.eventsBySeverity[event.severity] = (this.eventsBySeverity[event.severity] || 0) + 1;
    }

    this.lastEventTime = event.timestamp;

    return event;
  }

  private parseDataType(name: string): DataType {
    if (name.includes('MessageData')) return DataType.MessageData;
    if (name.includes('ExceptionData')) return DataType.ExceptionData;
    if (name.includes('RemoteDependencyData')) return DataType.RemoteDependencyData;
    if (name.includes('RequestData')) return DataType.RequestData;
    if (name.includes('EventData')) return DataType.EventData;
    return DataType.MessageData;
  }

  private parseDataTypeFields(event: TelemetryEvent, baseData: any): void {
    switch (event.dataType) {
      case DataType.MessageData:
        event.message = baseData.message;
        event.severity = baseData.severityLevel;
        break;
      case DataType.ExceptionData:
        if (baseData.exceptions && baseData.exceptions.length > 0) {
          event.exceptionType = baseData.exceptions[0].typeName;
          event.exceptionMessage = baseData.exceptions[0].message;
          event.message = baseData.exceptions[0].message;
        }
        event.severity = baseData.severityLevel;
        break;
      case DataType.RemoteDependencyData:
        event.dependencyType = baseData.type;
        event.target = baseData.target;
        event.duration = this.parseDuration(baseData.duration);
        event.success = baseData.success;
        event.resultCode = baseData.resultCode;
        event.message = `${baseData.name} - ${baseData.target}`;
        break;
      case DataType.RequestData:
        event.message = baseData.name;
        event.duration = this.parseDuration(baseData.duration);
        event.success = baseData.success;
        event.resultCode = baseData.responseCode;
        break;
      case DataType.EventData:
        event.message = baseData.name;
        break;
    }
  }

  private parseDuration(durationStr: string): number {
    // ISO 8601 format: PT1.234S -> 1234ms
    const match = durationStr.match(/PT([\d.]+)S/);
    if (match) {
      return Math.round(parseFloat(match[1]) * 1000);
    }
    return 0;
  }

  getEvents(limit: number = 100, offset: number = 0): TelemetryEvent[] {
    const events: TelemetryEvent[] = this.buffer.filter(e => e !== null);
    return events.slice(Math.max(0, events.length - offset - limit), events.length - offset);
  }

  getEventsByOperationId(operationId: string): TelemetryEvent[] {
    return this.indexByOperationId.get(operationId) || [];
  }

  getEventsByRoleName(roleName: string): TelemetryEvent[] {
    return this.indexByRoleName.get(roleName) || [];
  }

  getEventsByDataType(dataType: DataType): TelemetryEvent[] {
    return this.indexByDataType.get(dataType) || [];
  }

  searchEvents(query: string): TelemetryEvent[] {
    const searchLower = query.toLowerCase();
    return this.buffer
      .filter(e => e !== null)
      .filter(e => {
        const content = `${e.message} ${e.exceptionType} ${e.target} ${JSON.stringify(e.properties)}`.toLowerCase();
        return content.includes(searchLower);
      });
  }

  async clearBuffer(): Promise<void> {
    this.buffer = new Array(this.hotConfigService.getRingBufferSize()).fill(null);
    this.bufferIndex = 0;
    this.indexByOperationId.clear();
    this.indexByRoleName.clear();
    this.indexByDataType.clear();
    Object.keys(this.eventsByType).forEach(key => (this.eventsByType[key as DataType] = 0));
    this.eventsByService = {};
    this.eventsBySeverity = {};
    this.lastEventTime = 0;
  }

  getStatus(): TelemetryStatus {
    const events = this.buffer.filter(e => e !== null);
    return {
      ingestionEndpoint: `http://localhost:4004/v2/track`,
      eventsCount: events.length,
      eventsByType: this.eventsByType,
      eventsByService: this.eventsByService,
      eventsBySeverity: this.eventsBySeverity,
      lastEventTime: this.lastEventTime,
      bufferCapacity: this.hotConfigService.getRingBufferSize(),
      bufferUsage: events.length,
    };
  }
}
