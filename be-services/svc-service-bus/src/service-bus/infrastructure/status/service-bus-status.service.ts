import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { RealtimeService } from '@buswatch/shared-backend';
import { ServiceBusConfigService } from '../config/service-bus.config.js';
import { ServiceBusTopologyService } from '../admin/service-bus-topology.service.js';

export interface ServiceBusStatus {
  status: 'up' | 'down';
  latencyMs: number;
  detail: string;
  endpoint: string;
  httpStatus?: number;
  checkedAt: string;
}

const CHECK_EVERY_MS = 5000;

/**
 * Estado del emulador empujado por WebSocket (sala "sb", evento sb:status) cuando cambia, para que
 * la UI muestre Connected / Disconnected al instante. Cuando pasa de caído a arriba recrea el pool
 * AMQP: los links viejos quedaron rotos al reiniciarse el emulador (reconexión automática).
 */
@Injectable()
export class ServiceBusStatusService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ServiceBusStatusService.name);
  private timer?: ReturnType<typeof setInterval>;
  private last?: ServiceBusStatus;

  constructor(
    private readonly hot: ServiceBusConfigService,
    private readonly realtime: RealtimeService,
    private readonly topology: ServiceBusTopologyService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.refresh(), CHECK_EVERY_MS);
    this.timer.unref();
    void this.refresh();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async check(): Promise<ServiceBusStatus> {
    const started = Date.now();
    const endpoint = this.hot.config.healthUrl;
    const checkedAt = new Date().toISOString();
    let health: ServiceBusStatus;
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(2500) });
      const detail = await response.text();
      health = { status: response.ok ? 'up' : 'down', httpStatus: response.status, latencyMs: Date.now() - started, detail, endpoint, checkedAt };
    } catch (error) {
      health = { status: 'down', latencyMs: Date.now() - started, detail: error instanceof Error ? error.message : 'Health endpoint unreachable', endpoint, checkedAt };
    }
    if (health.status === 'up') return health;
    // Visto en el emulador: /health puede quedarse en "unhealthy" mientras AMQP y la administración funcionan.
    // Si la API de administración responde, el emulador está en servicio.
    try {
      const response = await fetch(this.hot.managementProbeUrl, { signal: AbortSignal.timeout(2500) });
      if (response.ok) {
        return { ...health, status: 'up', latencyMs: Date.now() - started, detail: `Management API answers (${health.detail.slice(0, 120)} on /health)` };
      }
    } catch {
      // Tampoco responde: está caído de verdad.
    }
    return health;
  }

  /** Comprueba, publica si cambió y reconecta si el emulador acaba de volver. */
  async refresh(): Promise<ServiceBusStatus> {
    const next = await this.check();
    const previous = this.last;
    this.last = next;
    if (previous?.status !== next.status) {
      if (previous?.status === 'down' && next.status === 'up') {
        await this.hot.reconnect();
        // Al arrancar, el emulador recrea las entidades desde config.json: la topología leída antes ya no vale.
        this.topology.invalidate();
        this.logger.log('Emulator is back: AMQP pool recreated');
      }
      this.realtime.emit('sb', 'sb:status', { ...next, previous: previous?.status ?? null });
    }
    return next;
  }
}
