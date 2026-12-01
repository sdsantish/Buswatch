import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { DockerOrchestratorService, RealtimeService, resolveDataDir } from '@buswatch/shared-backend';
import { ConnectionsService } from './connections.service.js';
import { ENGINES, type ConnectionSettings } from './drivers/driver.js';
import { PostgresConfigService } from './postgres.config.js';

export const LIQUIBASE_COMMANDS = {
  status: { args: ['status', '--verbose'], writes: false, label: 'status --verbose' },
  update: { args: ['update'], writes: true, label: 'update' },
  rollback: { args: ['rollback-count', '--count=1'], writes: true, label: 'rollback-count 1' },
  validate: { args: ['validate'], writes: false, label: 'validate' },
  'release-locks': { args: ['release-locks'], writes: true, label: 'release-locks' },
} as const;

export type LiquibaseCommand = keyof typeof LIQUIBASE_COMMANDS;

export interface PendingChangeset {
  file: string;
  id: string;
  author: string;
}

export interface LiquibaseRun {
  id: string;
  connectionId: string;
  database: string;
  command: LiquibaseCommand;
  commandLine: string;
  status: 'running' | 'succeeded' | 'failed';
  exitCode?: number | null;
  startedAt: string;
  finishedAt?: string;
  lines: string[];
}

const MAX_LINES = 3000;
const DEFAULT_PORTS: Record<ConnectionSettings['engine'], number> = { postgres: 5432, sqlserver: 1433, mysql: 3306 };

/** Java .properties value: backslashes escaped (Windows paths), newlines dropped. */
function prop(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/[\r\n]/g, '');
}

/**
 * Liquibase migrations against a saved connection. Runs in an ephemeral liquibase/liquibase container
 * (the changelog folder mounted read-only at /liquibase/changelog) or with the local CLI. Credentials go in
 * a temporary properties file, never on the command line. The output streams as postgres:liquibase.
 */
@Injectable()
export class LiquibaseService {
  private readonly logger = new Logger(LiquibaseService.name);
  private current?: { run: LiquibaseRun; child?: ChildProcess };
  private last?: LiquibaseRun;
  /** Pending changesets from the last status, per connection + database. */
  private readonly pending = new Map<string, { at: string; changesets: PendingChangeset[] }>();

  constructor(
    private readonly connections: ConnectionsService,
    private readonly hot: PostgresConfigService,
    private readonly docker: DockerOrchestratorService,
    private readonly realtime: RealtimeService,
  ) {}

  get settings() {
    const config = this.hot.config;
    return {
      mode: config.liquibaseMode,
      image: config.liquibaseImage,
      command: config.liquibaseCommand,
      changelogDir: config.liquibaseChangelogDir,
      changelogFile: config.liquibaseChangelogFile,
      contexts: config.liquibaseContexts,
      schema: config.liquibaseSchema,
    };
  }

  run(): LiquibaseRun | undefined {
    return this.current?.run ?? this.last;
  }

  pendingFor(connectionId: string, database: string) {
    return this.pending.get(`${connectionId}/${database}`) ?? null;
  }

  /** Changelog folder and master file must exist on this machine (the file relative to the folder). */
  private changelog(): { dir: string; file: string } {
    const { changelogDir, changelogFile } = this.settings;
    if (!changelogDir) throw new BadRequestException('Set the changelog folder first');
    const dir = resolve(changelogDir);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new BadRequestException(`${dir} is not a folder on this machine`);
    if (!changelogFile) throw new BadRequestException('Set the master changelog file (e.g. changelog.xml)');
    if (isAbsolute(changelogFile) || changelogFile.includes('..')) throw new BadRequestException('The changelog file must be relative to the changelog folder');
    if (!existsSync(join(dir, changelogFile))) throw new BadRequestException(`${changelogFile} does not exist in ${dir}`);
    return { dir, file: changelogFile.replace(/\\/g, '/') };
  }

  /** JDBC URL as seen from where Liquibase runs (the container reaches local databases on buswatch-net). */
  /** A Buswatch database container: reached from localhost, or by its name when the backend runs in Docker. */
  private onBuswatchNetwork(connection: ConnectionSettings): boolean {
    return Boolean(connection.containerName) && (/^(localhost|127\.0\.0\.1|::1)$/i.test(connection.host) || connection.host === connection.containerName);
  }

  private jdbc(connection: ConnectionSettings, database: string, docker: boolean): string {
    const local = /^(localhost|127\.0\.0\.1|::1)$/i.test(connection.host);
    let host = connection.host;
    let port = connection.port;
    if (docker && connection.containerName && this.onBuswatchNetwork(connection)) {
      host = connection.containerName;
      port = DEFAULT_PORTS[connection.engine];
    } else if (docker && local) {
      host = 'host.docker.internal';
    }
    if (connection.engine === 'sqlserver') return `jdbc:sqlserver://${host}:${port};databaseName=${database};encrypt=${connection.ssl};trustServerCertificate=true`;
    if (connection.engine === 'mysql') return `jdbc:mysql://${host}:${port}/${database}${connection.ssl ? '?useSSL=true' : '?useSSL=false&allowPublicKeyRetrieval=true'}`;
    return `jdbc:postgresql://${host}:${port}/${database}${connection.ssl ? '?sslmode=require' : ''}`;
  }

  async start(connectionId: string, database: string, command: LiquibaseCommand): Promise<LiquibaseRun> {
    if (this.current) throw new ConflictException(`Liquibase is already running ${this.current.run.command} on ${this.current.run.database}`);
    const definition = LIQUIBASE_COMMANDS[command];
    const connection = definition.writes ? (this.connections.writable(connectionId), this.connections.find(connectionId)) : this.connections.find(connectionId);
    const settings = this.settings;
    const changelog = this.changelog();
    const docker = settings.mode === 'docker';
    if (!docker && existsSync('/.dockerenv')) throw new BadRequestException('Local CLI mode needs the backend running on the host: use Docker mode');

    const id = randomUUID();
    const dir = join(resolveDataDir(), 'liquibase');
    await mkdir(dir, { recursive: true });
    const propsPath = join(dir, `${id}.properties`);
    const lines = [
      `url: ${prop(this.jdbc(connection, database, docker))}`,
      `username: ${prop(connection.user)}`,
      `password: ${prop(connection.password)}`,
      `changeLogFile: ${prop(changelog.file)}`,
      `searchPath: ${prop(docker ? '/liquibase/changelog' : changelog.dir)}`,
      ...(settings.contexts ? [`contexts: ${prop(settings.contexts)}`] : []),
      ...(settings.schema ? [`defaultSchemaName: ${prop(settings.schema)}`] : []),
    ];
    await writeFile(propsPath, `${lines.join('\n')}\n`, { mode: 0o600 });

    const args = docker
      ? [
          'run',
          '--rm',
          '--name',
          `buswatch-liquibase-${id.slice(0, 8)}`,
          ...(this.onBuswatchNetwork(connection) ? ['--network', 'buswatch-net'] : ['--add-host', 'host.docker.internal:host-gateway']),
          // The official image downloads the MySQL driver on start (it is not bundled for licensing reasons).
          ...(connection.engine === 'mysql' ? ['-e', 'INSTALL_MYSQL=true'] : []),
          '-v',
          `${this.docker.dockerPath(changelog.dir)}:/liquibase/changelog:ro`,
          '-v',
          `${this.docker.dockerPath(propsPath)}:/liquibase/buswatch.properties:ro`,
          settings.image,
          '--defaults-file=/liquibase/buswatch.properties',
          ...definition.args,
        ]
      : [`--defaults-file=${propsPath}`, ...definition.args];
    const commandLine = docker ? `docker run --rm … ${settings.image} ${definition.label}` : `${settings.command} ${definition.label}`;

    const run: LiquibaseRun = { id, connectionId, database, command, commandLine, status: 'running', startedAt: new Date().toISOString(), lines: [] };
    this.current = { run };
    this.emit(run, 'start', `$ ${commandLine}  (${ENGINES[connection.engine].label} ${connection.name} · ${database} · ${changelog.file})`);

    const child = docker ? this.docker.spawnDockerCli(args) : spawn(settings.command, args, { cwd: changelog.dir, shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    this.current.child = child;
    const onData = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
      for (const line of chunk.toString('utf8').replace(/\0/g, '').split(/\r?\n/)) if (line.trim()) this.emit(run, 'line', line, stream);
    };
    child.stdout?.on('data', onData('stdout'));
    child.stderr?.on('data', onData('stderr'));
    child.once('error', (error) => this.emit(run, 'line', `Could not start ${docker ? 'docker' : settings.command}: ${error.message}`, 'stderr'));
    child.once('close', (code) => {
      void rm(propsPath, { force: true });
      run.status = code === 0 ? 'succeeded' : 'failed';
      run.exitCode = code;
      run.finishedAt = new Date().toISOString();
      if (command === 'status' && code === 0) this.pending.set(`${connectionId}/${database}`, { at: run.finishedAt, changesets: this.parsePending(run.lines) });
      // A write (even a failed one: update stops halfway) makes the last status stale.
      if (definition.writes) {
        this.pending.delete(`${connectionId}/${database}`);
        this.connections.changed(connectionId, database);
      }
      this.last = run;
      this.current = undefined;
      this.emit(run, 'done', `${code === 0 ? '✓' : '✗'} ${definition.label} finished (exit ${code ?? 'signal'})`);
      this.logger.log(`liquibase ${definition.label} on ${connection.name}/${database}: exit ${code}`);
    });
    return run;
  }

  cancel(): void {
    this.current?.child?.kill();
  }

  /** "     sql/V013__x.sql::1.2.0-seed::contoso" lines of status --verbose. */
  private parsePending(lines: string[]): PendingChangeset[] {
    const result: PendingChangeset[] = [];
    for (const line of lines) {
      const match = /^\s+(\S[^:]*?)::(.+?)::(.+?)\s*$/.exec(line);
      if (match) result.push({ file: match[1], id: match[2], author: match[3] });
    }
    return result;
  }

  private emit(run: LiquibaseRun, phase: 'start' | 'line' | 'done', line: string, stream: 'stdout' | 'stderr' = 'stdout'): void {
    run.lines.push(line);
    if (run.lines.length > MAX_LINES) run.lines.splice(0, run.lines.length - MAX_LINES);
    this.realtime.emit('postgres', 'postgres:liquibase', { runId: run.id, connectionId: run.connectionId, database: run.database, command: run.command, phase, line, stream, status: run.status, exitCode: run.exitCode });
  }

  /** databasechangelog (applied changesets) and databasechangeloglock, read straight from the database. */
  async history(connectionId: string, database: string) {
    const connection = this.connections.find(connectionId);
    const driver = this.connections.driver(connectionId);
    const schema = this.settings.schema || (connection.engine === 'sqlserver' ? 'dbo' : connection.engine === 'mysql' ? database : 'public');
    const table = (name: string) =>
      connection.engine === 'sqlserver' ? `[${schema.replace(/]/g, ']]')}].[${name.toUpperCase()}]` : connection.engine === 'mysql' ? `\`${schema.replace(/`/g, '``')}\`.\`${name.toUpperCase()}\`` : `"${schema.replace(/"/g, '""')}".${name}`;
    const lower = (row: Record<string, unknown>) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.toLowerCase(), value]));
    let rows: Array<Record<string, unknown>> = [];
    let exists = true;
    try {
      const result = await driver.run(database, `SELECT id, author, filename, dateexecuted, orderexecuted, exectype, md5sum, description, comments, tag, labels, contexts, deployment_id FROM ${table('databasechangelog')} ORDER BY orderexecuted DESC`, true);
      rows = result.rows.map(lower);
    } catch (error) {
      if (!/does not exist|doesn't exist|Invalid object name|no such table/i.test((error as Error).message)) throw error;
      exists = false;
    }
    let lock: { exists: boolean; locked: boolean; lockedBy: string | null; lockGranted: string | null } = { exists: false, locked: false, lockedBy: null, lockGranted: null };
    try {
      const result = await driver.run(database, `SELECT locked, lockgranted, lockedby FROM ${table('databasechangeloglock')}`, true);
      const row = result.rows[0] ? lower(result.rows[0]) : undefined;
      lock = { exists: true, locked: row?.locked === true || row?.locked === 1 || row?.locked === '1', lockedBy: (row?.lockedby as string) ?? null, lockGranted: (row?.lockgranted as string) ?? null };
    } catch (error) {
      if (!/does not exist|doesn't exist|Invalid object name|no such table/i.test((error as Error).message)) throw error;
    }
    return { schema, exists, rows, lock };
  }
}
