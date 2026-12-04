import { apiFetch, type EnsureServiceResult } from '@buswatch/shared-sdk'

export type Engine = 'postgres' | 'sqlserver' | 'mysql'

export interface EngineInfo {
  label: string
  defaultPort: number
  azure: string
}

export interface ConnectionInput {
  name: string
  engine: Engine
  host: string
  port: number
  user: string
  password: string
  database: string
  ssl: boolean
  readOnly: boolean
  containerName?: string
}

export interface Connection extends ConnectionInput {
  id: string
  /** MySQL: a schema is a database. */
  supportsSchemas: boolean
  /** Type suggestions for the table designer. */
  types: string[]
}

export interface ConnectionStatus {
  connected: boolean
  version?: string
  latencyMs: number
  error?: string
  target?: string
}

export interface TableInfo {
  name: string
  kind: 'table' | 'view' | 'materialized view' | 'partitioned table' | 'foreign table'
  estimatedRows: number
  sizeBytes: number | null
}

export type SchemaObjectKind = 'function' | 'procedure' | 'trigger' | 'index' | 'sequence'

/** Non-relation objects of a schema, listed in the explorer by kind. */
export interface SchemaObject {
  kind: SchemaObjectKind
  name: string
  /** Table or view the trigger or index belongs to. */
  table?: string
  /** Function arguments and return type, trigger timing and events, index columns. */
  detail?: string
}

export interface SchemaInfo {
  name: string
  tables: TableInfo[]
  objects: SchemaObject[]
}

export interface ColumnInfo {
  name: string
  type: string
  nullable: boolean
  defaultValue: string | null
  primaryKey: boolean
  identity: boolean
}

export interface ColumnSpec {
  name: string
  type: string
  nullable: boolean
  primaryKey: boolean
  identity: boolean
  defaultValue?: string
}

export interface FieldInfo {
  name: string
  dataType: string
}

export interface QueryResult {
  command: string
  rowCount: number | null
  fields: FieldInfo[]
  rows: Array<Record<string, unknown>>
  durationMs: number
  truncated: boolean
  notices: string[]
}

export interface TableResult extends QueryResult {
  sql: string
  total: number
  columns: ColumnInfo[]
  limit: number
  offset: number
}

export interface TableRequest {
  database: string
  schema: string
  table: string
  limit: number
  offset: number
  orderBy?: string
  orderDir?: 'asc' | 'desc'
  filters: Array<{ column: string; value: string }>
}

export interface TableRef {
  database: string
  schema: string
  table: string
}

export type RowValues = Record<string, string | null>

const BASE = '/api/postgres'
const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const conn = (id: string) => `${BASE}/connections/${encodeURIComponent(id)}`
const query = (params: Record<string, string>) => new URLSearchParams(params).toString()

export const dbApi = {
  connections: () => apiFetch<{ engines: Record<Engine, EngineInfo>; connections: Connection[] }>(`${BASE}/connections`),
  createConnection: (input: ConnectionInput) => apiFetch<Connection>(`${BASE}/connections`, json('POST', input)),
  updateConnection: (id: string, input: ConnectionInput) => apiFetch<Connection>(conn(id), json('PUT', input)),
  deleteConnection: (id: string) => apiFetch<void>(conn(id), json('DELETE')),
  state: () => apiFetch<{ connections: Array<ConnectionInput & { id: string }> }>(`${BASE}/state`),
  importState: (connections: Array<ConnectionInput & { id: string }>) => apiFetch<unknown>(`${BASE}/state`, json('PUT', { connections })),

  status: (id: string) => apiFetch<ConnectionStatus>(`${conn(id)}/status`),
  start: (id: string) => apiFetch<EnsureServiceResult>(`${conn(id)}/start`, json('POST', {})),
  databases: (id: string) => apiFetch<{ databases: string[] }>(`${conn(id)}/databases`),
  schemas: (id: string, database: string) => apiFetch<{ schemas: SchemaInfo[] }>(`${conn(id)}/schemas?${query({ database })}`),
  columns: (id: string, ref: TableRef) => apiFetch<{ columns: ColumnInfo[] }>(`${conn(id)}/columns?${query({ ...ref })}`),
  table: (id: string, request: TableRequest) => apiFetch<TableResult>(`${conn(id)}/table`, json('POST', request)),
  query: (id: string, database: string, sql: string) => apiFetch<QueryResult>(`${conn(id)}/query`, json('POST', { database, sql })),

  insertRow: (id: string, ref: TableRef, values: RowValues) => apiFetch<{ row: Record<string, unknown> | null }>(`${conn(id)}/rows`, json('POST', { ...ref, values })),
  updateRow: (id: string, ref: TableRef, key: RowValues, values: RowValues) => apiFetch<{ affected: number }>(`${conn(id)}/rows`, json('PUT', { ...ref, key, values })),
  deleteRow: (id: string, ref: TableRef, key: RowValues) => apiFetch<{ affected: number }>(`${conn(id)}/rows/delete`, json('POST', { ...ref, key })),

  createDatabase: (id: string, name: string) => apiFetch<unknown>(`${conn(id)}/databases`, json('POST', { name })),
  dropDatabase: (id: string, name: string) => apiFetch<void>(`${conn(id)}/databases/${encodeURIComponent(name)}`, json('DELETE')),
  createSchema: (id: string, database: string, name: string) => apiFetch<unknown>(`${conn(id)}/schemas`, json('POST', { database, name })),
  dropSchema: (id: string, database: string, name: string) => apiFetch<unknown>(`${conn(id)}/schemas/delete`, json('POST', { database, name })),
  createTable: (id: string, database: string, schema: string, name: string, columns: ColumnSpec[]) => apiFetch<unknown>(`${conn(id)}/tables`, json('POST', { database, schema, name, columns })),
  dropTable: (id: string, ref: TableRef) => apiFetch<unknown>(`${conn(id)}/tables/delete`, json('POST', ref)),
  addColumn: (id: string, ref: TableRef, column: ColumnSpec) => apiFetch<unknown>(`${conn(id)}/columns`, json('POST', { ...ref, column })),
  dropColumn: (id: string, ref: TableRef, column: string) => apiFetch<unknown>(`${conn(id)}/columns/delete`, json('POST', { ...ref, column })),
}

export type LiquibaseCommand = 'status' | 'update' | 'rollback' | 'validate' | 'release-locks'

export interface LiquibaseSettings {
  mode: 'docker' | 'cli'
  image: string
  command: string
  changelogDir: string
  changelogFile: string
  contexts: string
  schema: string
}

/** A row of databasechangelog (column names lower-cased by the backend). */
export interface ChangelogRow {
  id: string
  author: string
  filename: string
  dateexecuted: string
  orderexecuted: number
  exectype: string
  md5sum: string | null
  description: string | null
  comments: string | null
  tag: string | null
  labels: string | null
  contexts: string | null
}

export interface LiquibaseRun {
  id: string
  connectionId: string
  database: string
  command: LiquibaseCommand
  commandLine: string
  status: 'running' | 'succeeded' | 'failed'
  exitCode?: number | null
  startedAt: string
  finishedAt?: string
  lines: string[]
}

export interface LiquibaseState {
  settings: LiquibaseSettings
  schema: string
  /** databasechangelog exists in the database. */
  exists: boolean
  rows: ChangelogRow[]
  lock: { exists: boolean; locked: boolean; lockedBy: string | null; lockGranted: string | null }
  /** Pending changesets from the last status of this connection + database (null = no status yet). */
  pending: { at: string; changesets: Array<{ file: string; id: string; author: string }> } | null
  run: LiquibaseRun | null
}

export const liquibaseApi = {
  state: (id: string, database: string) => apiFetch<LiquibaseState>(`${conn(id)}/liquibase?${query({ database })}`),
  run: (id: string, database: string, command: LiquibaseCommand) => apiFetch<{ runId: string; commandLine: string }>(`${conn(id)}/liquibase/run`, json('POST', { database, command })),
  cancel: () => apiFetch<{ ok: boolean }>(`${BASE}/liquibase/cancel`, json('POST', {})),
  saveSettings: (settings: Partial<LiquibaseSettings>) =>
    apiFetch<unknown>(
      `${BASE}/config`,
      json('POST', {
        ...(settings.mode !== undefined ? { liquibaseMode: settings.mode } : {}),
        ...(settings.image !== undefined ? { liquibaseImage: settings.image } : {}),
        ...(settings.command !== undefined ? { liquibaseCommand: settings.command } : {}),
        ...(settings.changelogDir !== undefined ? { liquibaseChangelogDir: settings.changelogDir } : {}),
        ...(settings.changelogFile !== undefined ? { liquibaseChangelogFile: settings.changelogFile } : {}),
        ...(settings.contexts !== undefined ? { liquibaseContexts: settings.contexts } : {}),
        ...(settings.schema !== undefined ? { liquibaseSchema: settings.schema } : {}),
      }),
    ),
}

export interface Preset {
  id: string
  name: string
  sql: string
}

export const PRESETS_KEY = 'buswatch.postgres.presets'
/** Connections mirrored for the workspace export/import. */
export const STATE_KEY = 'buswatch.postgres.state'

export const JSON_TYPES = new Set(['json', 'jsonb'])

export const ENGINE_LABEL: Record<Engine, string> = { postgres: 'PostgreSQL', sqlserver: 'SQL Server', mysql: 'MySQL' }
export const ENGINE_SHORT: Record<Engine, string> = { postgres: 'PG', sqlserver: 'MSSQL', mysql: 'MySQL' }

/** Value shown in an edit field: NULL stays null, objects as JSON, everything else as text. */
export function editable(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

export function errorText(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure)
}
