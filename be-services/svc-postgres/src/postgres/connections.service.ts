import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, ServiceUnavailableException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigStore, DockerOrchestratorService, RealtimeService } from '@buswatch/shared-backend';
import { PostgresConfigService } from './postgres.config.js';
import { ENGINES, type ConnectionSettings, type DbDriver } from './drivers/driver.js';
import { MySqlDriver } from './drivers/mysql.driver.js';
import { PostgresDriver } from './drivers/postgres.driver.js';
import { SqlServerDriver } from './drivers/sqlserver.driver.js';

const STORE = 'database-connections';

/** The databases Buswatch runs in Docker (docker-compose.yml), seeded the first time. */
function seed(): ConnectionSettings[] {
  return [
    {
      id: 'local-postgres',
      name: 'PostgreSQL (local)',
      engine: 'postgres',
      host: process.env.POSTGRES_HOST ?? 'localhost',
      port: Number(process.env.POSTGRES_PORT ?? 5432),
      user: process.env.POSTGRES_USER ?? 'buswatch',
      password: process.env.POSTGRES_PASSWORD ?? 'buswatch',
      database: process.env.POSTGRES_DB ?? 'buswatch_local',
      ssl: false,
      readOnly: false,
      containerName: process.env.POSTGRES_CONTAINER ?? 'buswatch-postgres',
    },
    {
      id: 'local-sqlserver',
      name: 'SQL Server (local)',
      engine: 'sqlserver',
      host: process.env.MSSQL_HOST ?? 'localhost',
      port: Number(process.env.MSSQL_PORT ?? 1433),
      user: 'sa',
      password: process.env.MSSQL_SA_PASSWORD ?? 'BusWatchLocal_123!',
      database: 'master',
      ssl: false,
      readOnly: false,
      containerName: 'buswatch-mssql',
    },
    {
      id: 'local-mysql',
      name: 'MySQL (local)',
      engine: 'mysql',
      host: process.env.MYSQL_HOST ?? 'localhost',
      port: Number(process.env.MYSQL_PORT ?? 3306),
      user: 'root',
      password: process.env.MYSQL_ROOT_PASSWORD ?? 'buswatch',
      database: 'buswatch_local',
      ssl: false,
      readOnly: false,
      containerName: 'buswatch-mysql',
    },
  ];
}

/** Saved connections (one per database server) and a driver per connection, recreated when they change. */
@Injectable()
export class ConnectionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConnectionsService.name);
  private connections: ConnectionSettings[] = [];
  private readonly drivers = new Map<string, DbDriver>();

  constructor(
    private readonly store: ConfigStore,
    private readonly hot: PostgresConfigService,
    private readonly docker: DockerOrchestratorService,
    private readonly realtime: RealtimeService,
  ) {
    hot.onChange(() => this.closeAll());
  }

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<{ connections: ConnectionSettings[] }>(STORE);
    this.connections = saved?.value.connections ?? seed();
    if (!saved) await this.persist();
    this.logger.log(`${this.connections.length} database connection(s): ${this.connections.map((item) => item.name).join(', ')}`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.closeAll();
  }

  private async closeAll(): Promise<void> {
    const drivers = [...this.drivers.values()];
    this.drivers.clear();
    await Promise.all(drivers.map((driver) => driver.close()));
  }

  private async persist(): Promise<void> {
    await this.store.write(STORE, { connections: this.connections });
  }

  list(): ConnectionSettings[] {
    return this.connections;
  }

  find(id: string): ConnectionSettings {
    const connection = this.connections.find((item) => item.id === id);
    if (!connection) throw new NotFoundException(`Connection ${id} not found`);
    return connection;
  }

  driver(id: string): DbDriver {
    const connection = this.find(id);
    let driver = this.drivers.get(id);
    if (!driver) {
      const options = { statementTimeoutMs: this.hot.config.statementTimeoutMs, maxRows: this.hot.config.maxRows };
      driver = connection.engine === 'sqlserver' ? new SqlServerDriver(connection, options) : connection.engine === 'mysql' ? new MySqlDriver(connection, options) : new PostgresDriver(connection, options);
      this.drivers.set(id, driver);
    }
    return driver;
  }

  /** Row edits and DDL: refused on read-only connections. */
  writable(id: string): DbDriver {
    const connection = this.find(id);
    if (connection.readOnly) throw new ForbiddenException(`${connection.name} is read-only: turn read-only off in the connection to modify it`);
    return this.driver(id);
  }

  changed(id: string, database?: string): void {
    this.realtime.emit('postgres', 'postgres:changed', { connectionId: id, database });
  }

  async upsert(input: Omit<ConnectionSettings, 'id'>, id?: string): Promise<ConnectionSettings> {
    const clash = this.connections.find((item) => item.name === input.name.trim() && item.id !== id);
    if (clash) throw new ConflictException(`A connection named ${input.name} already exists`);
    const connection: ConnectionSettings = { ...input, name: input.name.trim(), id: id ?? randomUUID() };
    if (id) {
      this.find(id);
      this.connections = this.connections.map((item) => (item.id === id ? connection : item));
      await this.drivers.get(id)?.close();
      this.drivers.delete(id);
    } else {
      this.connections.push(connection);
    }
    await this.persist();
    this.changed(connection.id);
    return connection;
  }

  async remove(id: string): Promise<void> {
    this.find(id);
    await this.drivers.get(id)?.close();
    this.drivers.delete(id);
    this.connections = this.connections.filter((item) => item.id !== id);
    await this.persist();
    this.changed(id);
  }

  async replace(connections: ConnectionSettings[]): Promise<void> {
    await this.closeAll();
    this.connections = connections;
    await this.persist();
    this.changed('');
  }

  async status(id: string) {
    const connection = this.find(id);
    const started = performance.now();
    try {
      const version = await this.driver(id).version();
      return { connected: true, version, latencyMs: Math.round(performance.now() - started) };
    } catch (error) {
      return { connected: false, latencyMs: Math.round(performance.now() - started), error: (error as Error).message, target: `${ENGINES[connection.engine].label} ${connection.host}:${connection.port}` };
    }
  }

  /**
   * Spin up: starts the connection's container, or creates it from docker-compose the first time
   * (buswatch-mysql), and waits until the database accepts queries. Same shape as EnsureServiceResult.
   */
  async start(id: string) {
    const connection = this.find(id);
    const started = Date.now();
    const containerName = connection.containerName;
    if ((await this.status(id)).connected) return { service: id, status: 'already-running', strategy: 'probe', containers: [{ containerName, status: 'already-running' }], elapsedMs: Date.now() - started };
    if (!containerName) throw new ServiceUnavailableException(`${connection.name} has no Docker container to start: it is an external server`);
    let strategy = 'docker';
    try {
      await this.docker.containerAction(containerName, 'start');
    } catch {
      strategy = 'compose';
      const result = await this.docker.composeUp(this.hot.config.composeFile, containerName, 'postgres');
      if (result.exitCode !== 0) throw new ServiceUnavailableException(`docker compose up ${containerName} failed: ${result.output.slice(-3).join(' | ')}`);
    }
    // SQL Server and MySQL take a while on first start (MySQL initialises its data directory).
    for (let attempt = 0; attempt < 120; attempt += 1) {
      await this.drivers.get(id)?.close();
      this.drivers.delete(id);
      if ((await this.status(id)).connected) return { service: id, status: 'started', strategy, containers: [{ containerName, status: 'started' }], elapsedMs: Date.now() - started };
      await new Promise((done) => setTimeout(done, 1500));
    }
    throw new ServiceUnavailableException(`${containerName} started but ${connection.name} did not accept connections within 3 minutes`);
  }
}
