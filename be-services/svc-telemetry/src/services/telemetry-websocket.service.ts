import { Injectable, OnModuleInit } from '@nestjs/common';
import { TelemetryIngestService } from './telemetry-ingest.service';

/**
 * WebSocket events broadcasting service.
 * This would be integrated with your Socket.io room "telemetry"
 * in a production setup. For now, it's a placeholder for event streaming.
 */
@Injectable()
export class TelemetryWebSocketService implements OnModuleInit {
  private lastFlushTime = Date.now();
  private flushInterval = 100; // ms

  constructor(private ingestService: TelemetryIngestService) {}

  onModuleInit() {
    // Start flush timer
    setInterval(() => {
      const now = Date.now();
      if (now - this.lastFlushTime >= this.flushInterval) {
        this.flushEvents();
        this.lastFlushTime = now;
      }
    }, this.flushInterval);
  }

  /**
   * Emit events to all connected WebSocket clients in room "telemetry"
   * Integration point: connect to Socket.io server and emit via io.to('telemetry').emit(...)
   */
  private flushEvents(): void {
    const status = this.ingestService.getStatus();

    // This would be called from a Socket.io server instance:
    // io.to('telemetry').emit('status_update', status);
    // io.to('telemetry').emit('new_events', recentEvents);

    if (status.eventCount > 0) {
      // console.log(`[WebSocket Flush] ${status.eventCount} events, buffer at ${status.bufferIndex}/${status.bufferSize}`);
    }
  }

  /**
   * Push a configuration change event to all connected clients
   */
  pushConfigUpdate(config: any): void {
    // io.to('telemetry').emit('config_changed', config);
  }

  /**
   * Push a buffer clear event
   */
  pushBufferClear(): void {
    // io.to('telemetry').emit('buffer_cleared');
  }
}
