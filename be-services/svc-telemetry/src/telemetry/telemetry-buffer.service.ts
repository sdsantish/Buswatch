import { Injectable, Logger } from '@nestjs/common';
import { RealtimeService } from '@buswatch/shared-backend';
import type { TelemetryItem } from './envelope.js';
import { TelemetryConfigService } from './telemetry.config.js';

export interface ReceiverStats {
  /** Items aceptados desde el arranque (o el último Clear). */
  accepted: number;
  /** Items expulsados del buffer por tamaño. */
  evicted: number;
  /** Envelopes rechazados (JSON inválido, gzip roto...). */
  rejected: number;
  batches: number;
  lastBatchAt?: string;
  bufferSize: number;
  buffered: number;
}

/** Buffer circular en memoria de la telemetría recibida, con difusión a la sala "telemetry". */
@Injectable()
export class TelemetryBufferService {
  private readonly logger = new Logger(TelemetryBufferService.name);
  private items: TelemetryItem[] = [];
  private stats = { accepted: 0, evicted: 0, rejected: 0, batches: 0, lastBatchAt: undefined as string | undefined };

  constructor(
    private readonly hot: TelemetryConfigService,
    private readonly realtime: RealtimeService,
  ) {
    hot.onChange((config) => this.trim(config.bufferSize));
  }

  private trim(size: number) {
    const overflow = this.items.length - size;
    if (overflow > 0) {
      this.items.splice(0, overflow);
      this.stats.evicted += overflow;
    }
  }

  add(items: TelemetryItem[], rejected: number): void {
    this.stats.batches += 1;
    this.stats.rejected += rejected;
    this.stats.lastBatchAt = new Date().toISOString();
    if (items.length === 0) return;
    this.items.push(...items);
    this.stats.accepted += items.length;
    this.trim(this.hot.config.bufferSize);
    this.realtime.emit('telemetry', 'telemetry:items', { items });
    this.logger.debug(`Accepted ${items.length} item(s)`);
  }

  list(limit?: number): TelemetryItem[] {
    return limit ? this.items.slice(-limit) : [...this.items];
  }

  clear(): number {
    const removed = this.items.length;
    this.items = [];
    this.stats = { accepted: 0, evicted: 0, rejected: 0, batches: 0, lastBatchAt: undefined };
    this.realtime.emit('telemetry', 'telemetry:cleared', { removed });
    return removed;
  }

  snapshot(): ReceiverStats {
    return { ...this.stats, bufferSize: this.hot.config.bufferSize, buffered: this.items.length };
  }
}
