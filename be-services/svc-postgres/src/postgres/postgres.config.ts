import { Injectable } from '@nestjs/common';
import { IsInt, IsString, Max, Min } from 'class-validator';
import { resolve } from 'node:path';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

/** General settings of the Databases module. The connections themselves live in database-connections. */
export class PostgresConfigDto {
  /** Timeout of each statement (statement_timeout / requestTimeout / query timeout). */
  @IsInt()
  @Min(100)
  @Max(600_000)
  statementTimeoutMs!: number;

  /** Rows returned by the SQL console (the rest are dropped and the result says so). */
  @IsInt()
  @Min(1)
  @Max(100_000)
  maxRows!: number;

  /** docker-compose used to create a missing database container (buswatch-mysql the first time). */
  @IsString()
  composeFile!: string;
}

export type PostgresConfig = InstanceType<typeof PostgresConfigDto>;

@Injectable()
export class PostgresConfigService extends HotConfigService<PostgresConfig> {
  private readonly listeners = new Set<() => Promise<void> | void>();

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('postgres', 'postgres', PostgresConfigDto, store, realtime);
  }

  protected defaults(): PostgresConfig {
    return {
      statementTimeoutMs: Number(process.env.POSTGRES_STATEMENT_TIMEOUT_MS ?? 15_000),
      maxRows: Number(process.env.POSTGRES_MAX_ROWS ?? 1000),
      composeFile: process.env.DATABASES_COMPOSE_FILE ?? resolve('../docker-compose.yml'),
    };
  }

  /** The drivers keep pools created with the timeouts: they are closed and recreated on change. */
  onChange(listener: () => Promise<void> | void): void {
    this.listeners.add(listener);
  }

  protected async onConfigReload(): Promise<void> {
    for (const listener of this.listeners) await listener();
  }

  protected async dispose(): Promise<void> {}
}
