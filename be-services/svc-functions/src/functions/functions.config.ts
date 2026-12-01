import { Injectable } from '@nestjs/common';
import { IsInt, Max, Min } from 'class-validator';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class FunctionsConfigDto {
  /** Tiempo máximo de cada llamada a un host de Functions (admin o HTTP). */
  @IsInt()
  @Min(500)
  @Max(120_000)
  requestTimeoutMs!: number;

  /** Cada cuánto la UI consulta /admin/host/status de cada host. */
  @IsInt()
  @Min(1000)
  @Max(60_000)
  statusPollMs!: number;
}

export type FunctionsConfig = InstanceType<typeof FunctionsConfigDto>;

@Injectable()
export class FunctionsConfigService extends HotConfigService<FunctionsConfig> {
  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('functions', 'functions', FunctionsConfigDto, store, realtime);
  }

  protected defaults(): FunctionsConfig {
    return {
      requestTimeoutMs: Number(process.env.FUNCTIONS_REQUEST_TIMEOUT_MS ?? 10_000),
      statusPollMs: Number(process.env.FUNCTIONS_STATUS_POLL_MS ?? 5000),
    };
  }

  // Sin clientes persistentes: cada llamada lee el timeout vigente.
  protected async onConfigReload(): Promise<void> {}

  protected async dispose(): Promise<void> {}
}
