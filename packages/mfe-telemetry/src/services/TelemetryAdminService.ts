import axios, { AxiosInstance } from 'axios';
import { TelemetryEvent, TelemetryConfig, EventsResponse, TelemetryStatus } from '@buswatch/svc-telemetry';

export class TelemetryAdminService {
  private client: AxiosInstance;

  constructor(baseURL = 'http://localhost:4004') {
    this.client = axios.create({
      baseURL,
      timeout: 5000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  /**
   * Ingest telemetry events (from Application Insights SDKs)
   */
  async track(payload: any): Promise<void> {
    await this.client.post('/v2/track', payload);
  }

  /**
   * Retrieve telemetry events with optional filtering
   */
  async getEvents(filters?: {
    operationId?: string;
    roleName?: string;
    dataType?: string;
    severity?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<EventsResponse> {
    const response = await this.client.get('/api/telemetry/events', {
      params: filters,
    });
    return response.data;
  }

  /**
   * Get current status of the telemetry buffer
   */
  async getStatus(): Promise<TelemetryStatus> {
    const response = await this.client.get('/api/telemetry/status');
    return response.data;
  }

  /**
   * Clear all events from the buffer
   */
  async clearEvents(): Promise<void> {
    await this.client.delete('/api/telemetry/events');
  }

  /**
   * Get current configuration
   */
  async getConfig(): Promise<TelemetryConfig> {
    const response = await this.client.get('/api/telemetry/config');
    return response.data;
  }

  /**
   * Update configuration
   */
  async updateConfig(config: Partial<TelemetryConfig>): Promise<TelemetryConfig> {
    const response = await this.client.post('/api/telemetry/config', config);
    return response.data;
  }

  /**
   * Generate or update APPLICATIONINSIGHTS_CONNECTION_STRING
   */
  async generateConnectionString(host: string, port: number): Promise<{ connectionString: string }> {
    const response = await this.client.post('/api/telemetry/connection-string', {
      host,
      port,
    });
    return response.data;
  }

  /**
   * Copy connection string to clipboard
   */
  copyToClipboard(text: string): void {
    navigator.clipboard.writeText(text);
  }
}
