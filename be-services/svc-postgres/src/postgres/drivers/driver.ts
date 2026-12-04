import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';

export type Engine = 'postgres' | 'sqlserver' | 'mysql';

export const ENGINES: Record<Engine, { label: string; defaultPort: number; azure: string }> = {
  postgres: { label: 'PostgreSQL', defaultPort: 5432, azure: 'Azure Database for PostgreSQL' },
  sqlserver: { label: 'SQL Server', defaultPort: 1433, azure: 'Azure SQL Database' },
  mysql: { label: 'MySQL', defaultPort: 3306, azure: 'Azure Database for MySQL' },
};

export interface ConnectionSettings {
  id: string;
  name: string;
  engine: Engine;
  host: string;
  port: number;
  user: string;
  password: string;
  /** Database used to log in and listed first. */
  database: string;
  ssl: boolean;
  /** Blocks every write: row edits, DDL, and the SQL console runs inside a rolled-back / read-only transaction. */
  readOnly: boolean;
  /** Docker container behind the connection (Spin up). */
  containerName?: string;
}

export interface DriverOptions {
  statementTimeoutMs: number;
  maxRows: number;
}

export interface FieldInfo {
  name: string;
  dataType: string;
}

export interface QueryResult {
  command: string;
  rowCount: number | null;
  fields: FieldInfo[];
  rows: Array<Record<string, unknown>>;
  durationMs: number;
  truncated: boolean;
  notices: string[];
}

export interface TableInfo {
  name: string;
  kind: 'table' | 'view' | 'materialized view' | 'partitioned table' | 'foreign table';
  estimatedRows: number;
  sizeBytes: number | null;
}

export type SchemaObjectKind = 'function' | 'procedure' | 'trigger' | 'index' | 'sequence';

/** Non-relation objects of a schema, listed in the explorer by kind. */
export interface SchemaObject {
  kind: SchemaObjectKind;
  name: string;
  /** Table or view the trigger or index belongs to. */
  table?: string;
  /** Short summary: function arguments and return type, trigger timing and events, index columns. */
  detail?: string;
}

export interface SchemaInfo {
  name: string;
  tables: TableInfo[];
  objects: SchemaObject[];
}

export interface ColumnInfo {
  name: string;
  type: string;
  nullable: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
  identity: boolean;
}

/** A column in the table designer or in "add column". */
export interface ColumnSpec {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  identity: boolean;
  /** SQL expression (e.g. 0, 'pending', now(), gen_random_uuid()). */
  defaultValue?: string;
}

export interface RowsRequest {
  schema: string;
  table: string;
  limit: number;
  offset: number;
  orderBy?: string;
  orderDir?: 'asc' | 'desc';
  filters: Array<{ column: string; value: string }>;
}

export interface RowsResult extends QueryResult {
  sql: string;
  total: number;
  columns: ColumnInfo[];
  limit: number;
  offset: number;
}

/** Values edited in the UI: strings (cast by the database) or null. */
export type RowValues = Record<string, string | null>;

export interface DbDriver {
  readonly engine: Engine;
  /** MySQL has no schemas inside a database: database = schema. */
  readonly supportsSchemas: boolean;
  /** Type suggestions for the table designer. */
  readonly types: string[];
  version(): Promise<string>;
  databases(): Promise<string[]>;
  schemas(database: string): Promise<SchemaInfo[]>;
  columns(database: string, schema: string, table: string): Promise<ColumnInfo[]>;
  rows(database: string, request: RowsRequest): Promise<RowsResult>;
  run(database: string, sql: string, readOnly: boolean): Promise<QueryResult>;
  insert(database: string, schema: string, table: string, values: RowValues): Promise<Record<string, unknown> | null>;
  update(database: string, schema: string, table: string, key: RowValues, values: RowValues): Promise<number>;
  remove(database: string, schema: string, table: string, key: RowValues): Promise<number>;
  createDatabase(name: string): Promise<void>;
  dropDatabase(name: string): Promise<void>;
  createSchema(database: string, name: string): Promise<void>;
  dropSchema(database: string, name: string): Promise<void>;
  createTable(database: string, schema: string, name: string, columns: ColumnSpec[]): Promise<void>;
  dropTable(database: string, schema: string, table: string): Promise<void>;
  addColumn(database: string, schema: string, table: string, column: ColumnSpec): Promise<void>;
  dropColumn(database: string, schema: string, table: string, column: string): Promise<void>;
  close(): Promise<void>;
}

/** Names for new objects: no quotes or control characters; the drivers quote them anyway. */
export const OBJECT_NAME = /^[A-Za-z_][A-Za-z0-9_$\- ]{0,127}$/;
/** Column types: a word or words with an optional (n) / (p,s) / (max) and [] (PostgreSQL arrays). */
export const COLUMN_TYPE = /^[A-Za-z][A-Za-z0-9_ ]{0,60}(\(\s*(\d+|max)\s*(,\s*\d+\s*)?\))?( unsigned)?(\[\])?$/i;

export function checkName(kind: string, name: string): string {
  if (!OBJECT_NAME.test(name)) throw new BadRequestException(`${kind} name "${name}": letters, digits, _, $, - and spaces, starting with a letter or _`);
  return name;
}

export function checkColumns(columns: ColumnSpec[]): void {
  if (!columns.length) throw new BadRequestException('A table needs at least one column');
  const seen = new Set<string>();
  for (const column of columns) {
    checkName('Column', column.name);
    if (seen.has(column.name.toLowerCase())) throw new BadRequestException(`Column ${column.name} is defined twice`);
    seen.add(column.name.toLowerCase());
    if (!COLUMN_TYPE.test(column.type.trim())) throw new BadRequestException(`Column ${column.name}: "${column.type}" is not a valid type`);
    if (column.defaultValue && /;|--|\/\*/.test(column.defaultValue)) throw new BadRequestException(`Column ${column.name}: the default must be a single expression`);
  }
}

/** Keys of the row being edited must be exactly the primary key. */
export function checkKey(columns: ColumnInfo[], key: RowValues, table: string): string[] {
  const primary = columns.filter((column) => column.primaryKey).map((column) => column.name);
  if (!primary.length) throw new BadRequestException(`${table} has no primary key: edit it with SQL in the console`);
  for (const name of primary) if (!(name in key)) throw new BadRequestException(`Missing primary key column ${name}`);
  return primary;
}

export function checkColumnsExist(columns: ColumnInfo[], names: string[]): void {
  const known = new Set(columns.map((column) => column.name));
  for (const name of names) if (!known.has(name)) throw new BadRequestException(`Unknown column ${name}`);
}

/** Connection errors become 503 with the target, SQL errors 400 with the engine's message. */
export function translate(error: unknown, target: string): never {
  if (error instanceof BadRequestException || error instanceof ServiceUnavailableException) throw error;
  const failure = error as { code?: string | number; message?: string; originalError?: { message?: string } };
  const message = failure.originalError?.message ?? failure.message ?? String(error);
  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ESOCKET|timeout exceeded when trying to connect|Connection terminated|Failed to connect|connect ETIMEDOUT|PROTOCOL_CONNECTION_LOST|Login failed/i.test(`${failure.code ?? ''} ${message}`)) {
    throw new ServiceUnavailableException(`${target} is not reachable (${message})`);
  }
  throw new BadRequestException(message);
}

/** JSON-friendly cell values: Buffer as \x…, Date as ISO, bigint as string. */
export function plain(value: unknown): unknown {
  if (Buffer.isBuffer(value)) return `\\x${value.toString('hex')}`;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  return value;
}

export function plainRow(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, plain(value)]));
}

export function elapsed(started: number): number {
  return Math.round((performance.now() - started) * 100) / 100;
}

/** LIKE pattern for the column filters: the value is matched anywhere, with %, _ and \ escaped. */
export function likePattern(value: string): string {
  return `%${value.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}
