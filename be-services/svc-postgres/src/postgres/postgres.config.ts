import { Injectable } from '@nestjs/common';
import { IsIn, IsInt, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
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

  /** Liquibase: ephemeral container (docker) or the CLI installed on this machine (cli). */
  @IsIn(['docker', 'cli'])
  liquibaseMode!: 'docker' | 'cli';

  @IsString()
  @Matches(/^[a-z0-9][a-z0-9._/-]*(:[A-Za-z0-9._-]+)?$/, { message: 'liquibaseImage must be a docker image reference' })
  liquibaseImage!: string;

  /** CLI mode: the liquibase executable (on PATH, or a full path). */
  @IsString()
  @MaxLength(1024)
  liquibaseCommand!: string;

  /** Folder with the changelogs, mounted at /liquibase/changelog in Docker mode. */
  @IsString()
  @MaxLength(1024)
  liquibaseChangelogDir!: string;

  /** Master changelog relative to the folder (changelog.xml, db.changelog-master.yaml…). */
  @IsString()
  @MaxLength(512)
  liquibaseChangelogFile!: string;

  /** --contexts (empty = all). */
  @IsString()
  @MaxLength(256)
  liquibaseContexts!: string;

  /** Schema of databasechangelog and default schema (empty = public / dbo / the database). */
  @IsString()
  @MaxLength(128)
  liquibaseSchema!: string;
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
      liquibaseMode: process.env.LIQUIBASE_MODE === 'cli' ? 'cli' : 'docker',
      liquibaseImage: process.env.LIQUIBASE_IMAGE ?? 'liquibase/liquibase:4.27',
      liquibaseCommand: process.env.LIQUIBASE_COMMAND ?? 'liquibase',
      liquibaseChangelogDir: process.env.LIQUIBASE_CHANGELOG_DIR ?? '',
      liquibaseChangelogFile: process.env.LIQUIBASE_CHANGELOG_FILE ?? 'changelog.xml',
      liquibaseContexts: process.env.LIQUIBASE_CONTEXTS ?? '',
      liquibaseSchema: process.env.LIQUIBASE_SCHEMA ?? '',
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
