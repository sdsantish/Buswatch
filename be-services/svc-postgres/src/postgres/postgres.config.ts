import { Injectable } from '@nestjs/common';
import { IsBoolean, IsInt, IsNotEmpty, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import pg from 'pg';
import { ConfigStore, HotConfigService, RealtimeService } from '@buswatch/shared-backend';

export class PostgresConfigDto {
  @IsString()
  @Matches(/^[A-Za-z0-9.-]+$/, { message: 'host must be a hostname or IP' })
  host!: string;

  @IsInt()
  @Min(1)
  @Max(65_535)
  port!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(63)
  database!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(63)
  user!: string;

  @IsString()
  @MaxLength(256)
  password!: string;

  @IsBoolean()
  ssl!: boolean;

  /** statement_timeout de cada consulta. */
  @IsInt()
  @Min(100)
  @Max(600_000)
  statementTimeoutMs!: number;

  /** Filas máximas devueltas por el SQL runner (el resto se descarta y se avisa). */
  @IsInt()
  @Min(1)
  @Max(100_000)
  maxRows!: number;

  /** El SQL runner abre la transacción READ ONLY (INSERT/UPDATE/DDL fallan). */
  @IsBoolean()
  readOnly!: boolean;

  /** Contenedor Docker de la base (Spin up desde la UI). */
  @IsString()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/, { message: 'containerName must be a Docker container name' })
  containerName!: string;
}

export type PostgresConfig = InstanceType<typeof PostgresConfigDto>;

/** date, time, timetz, timestamp, timestamptz e interval (y sus arrays) se devuelven como texto. */
const RAW_TEXT_TYPES = new Set([1082, 1083, 1266, 1114, 1184, 1186, 1182, 1183, 1270, 1115, 1185, 1187]);

/** Pool de node-postgres recreado en cada recarga de configuración. */
@Injectable()
export class PostgresConfigService extends HotConfigService<PostgresConfig> {
  private current?: pg.Pool;

  constructor(store: ConfigStore, realtime: RealtimeService) {
    super('postgres', 'postgres', PostgresConfigDto, store, realtime);
  }

  protected defaults(): PostgresConfig {
    return {
      host: process.env.POSTGRES_HOST ?? 'localhost',
      port: Number(process.env.POSTGRES_PORT ?? 5432),
      database: process.env.POSTGRES_DB ?? 'buswatch_local',
      user: process.env.POSTGRES_USER ?? 'buswatch',
      password: process.env.POSTGRES_PASSWORD ?? 'buswatch',
      ssl: process.env.POSTGRES_SSL === 'true',
      statementTimeoutMs: Number(process.env.POSTGRES_STATEMENT_TIMEOUT_MS ?? 15_000),
      maxRows: Number(process.env.POSTGRES_MAX_ROWS ?? 1000),
      readOnly: (process.env.POSTGRES_READ_ONLY ?? 'true') !== 'false',
      containerName: process.env.POSTGRES_CONTAINER ?? 'buswatch-postgres',
    };
  }

  get pool(): pg.Pool {
    if (!this.current) throw new Error('PostgreSQL pool is not ready');
    return this.current;
  }

  protected async onConfigReload(next: PostgresConfig): Promise<void> {
    const previous = this.current;
    this.current = new pg.Pool({
      host: next.host,
      port: next.port,
      database: next.database,
      user: next.user,
      password: next.password,
      ssl: next.ssl ? { rejectUnauthorized: false } : undefined,
      max: 5,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30_000,
      statement_timeout: next.statementTimeoutMs,
      application_name: 'buswatch',
      // Fechas tal como las imprime Postgres: node-postgres interpreta timestamp (sin zona) en la zona
      // local del proceso y el JSON lo pasaría a UTC, desplazando la hora que se ve.
      types: { getTypeParser: ((oid: number, format?: 'text' | 'binary') => (RAW_TEXT_TYPES.has(oid) ? (value: string) => value : pg.types.getTypeParser(oid, format))) as typeof pg.types.getTypeParser },
    });
    // Un error de un cliente inactivo (p. ej. la base se apagó) no debe tumbar el proceso.
    this.current.on('error', (error) => this.logger.warn(`Idle client error: ${error.message}`));
    await previous?.end().catch(() => undefined);
  }

  protected async dispose(): Promise<void> {
    await this.current?.end().catch(() => undefined);
    this.current = undefined;
  }
}
