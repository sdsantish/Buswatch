/**
 * Application Insights Telemetry Types
 * Follows Azure Application Insights Envelope schema
 */

export enum DataType {
  MessageData = 'MessageData',
  ExceptionData = 'ExceptionData',
  RemoteDependencyData = 'RemoteDependencyData',
  RequestData = 'RequestData',
  EventData = 'EventData',
  AvailabilityData = 'AvailabilityData',
  PerformanceCounterData = 'PerformanceCounterData',
}

export enum SeverityLevel {
  Verbose = 0,
  Information = 1,
  Warning = 2,
  Error = 3,
  Critical = 4,
}

export interface Tags {
  'ai.cloud.roleName'?: string;
  'ai.cloud.roleInstance'?: string;
  'ai.operation.id'?: string;
  'ai.operation.name'?: string;
  'ai.operation.parentId'?: string;
  'ai.session.id'?: string;
  'ai.user.id'?: string;
  'ai.user.accountId'?: string;
  'ai.internal.sdkVersion'?: string;
  'ai.internal.agentVersion'?: string;
  [key: string]: string | undefined;
}

export interface MessageData {
  ver: number;
  message: string;
  severityLevel?: SeverityLevel;
  properties?: Record<string, string>;
  measurements?: Record<string, number>;
}

export interface ExceptionData {
  ver: number;
  exceptions: Array<{
    id: number;
    outerId?: number;
    typeName: string;
    message: string;
    hasFullStack?: boolean;
    stack?: string;
    parsedStack?: Array<{
      level: number;
      method: string;
      assembly?: string;
      fileName?: string;
      line?: number;
    }>;
  }>;
  severityLevel?: SeverityLevel;
  problemId?: string;
  properties?: Record<string, string>;
  measurements?: Record<string, number>;
}

export interface RemoteDependencyData {
  ver: number;
  name: string;
  id: string;
  resultCode: string;
  duration: string;
  success: boolean;
  type: string; // e.g., 'SQL', 'Http', 'Queue', 'Blob'
  target?: string;
  data?: string;
  dependencyKind?: string;
  async?: boolean;
  dependencySource?: number;
  properties?: Record<string, string>;
  measurements?: Record<string, number>;
}

export interface RequestData {
  ver: number;
  id: string;
  name: string;
  source?: string;
  duration: string;
  responseCode: string;
  success: boolean;
  url?: string;
  properties?: Record<string, string>;
  measurements?: Record<string, number>;
}

export interface EventData {
  ver: number;
  name: string;
  properties?: Record<string, string>;
  measurements?: Record<string, number>;
}

export interface Envelope {
  time: string;
  iKey: string;
  tags: Tags;
  name: string; // e.g., 'Microsoft.ApplicationInsights.MessageData'
  data: {
    baseType: DataType;
    baseData: MessageData | ExceptionData | RemoteDependencyData | RequestData | EventData | any;
  };
  sampleRate?: number;
  instrumentationKey?: string;
}

export interface TelemetryEvent {
  id: string;
  timestamp: number;
  envelope: Envelope;
  dataType: DataType;
  severity?: SeverityLevel;
  operationId?: string;
  operationName?: string;
  operationParentId?: string;
  roleName?: string;
  roleInstance?: string;
  message?: string;
  duration?: number;
  success?: boolean;
  resultCode?: string;
  exceptionType?: string;
  exceptionMessage?: string;
  dependencyType?: string;
  target?: string;
  properties?: Record<string, string>;
}

export interface TelemetryConfig {
  ringBufferSize: number;
  flushIntervalMs: number;
  excludeFilter?: string[]; // Exclude logs containing these strings
  excludeServices?: string[]; // Exclude specific services by roleName
  applicationInsightsConnectionString?: string;
}

export interface TelemetryStatus {
  ingestionEndpoint: string;
  eventsCount: number;
  eventsByType: Record<DataType, number>;
  eventsByService: Record<string, number>;
  eventsBySeverity: Record<SeverityLevel, number>;
  lastEventTime?: number;
  bufferCapacity: number;
  bufferUsage: number;
}
