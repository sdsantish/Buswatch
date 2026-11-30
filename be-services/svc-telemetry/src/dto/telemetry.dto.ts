import { DataType, SeverityLevel, Envelope } from '../types';

export class CreateTelemetryConfigDto {
  ringBufferSize?: number;
  flushIntervalMs?: number;
  excludeFilter?: string[];
  excludeServices?: string[];
  applicationInsightsConnectionString?: string;
}

export class TrackTelemetryDto {
  envelope: Envelope;
}

export class TelemetryFilterDto {
  operationId?: string;
  roleName?: string;
  dataType?: DataType;
  severity?: SeverityLevel;
  search?: string;
  limit?: number;
  offset?: number;
}

export class TelemetryResponse {
  success: boolean;
  message?: string;
  data?: any;
  timestamp: number;
}

export class EventsResponse extends TelemetryResponse {
  total: number;
  events: any[];
}
