import { apiFetch, type EnsureServiceResult } from '@buswatch/shared-sdk'

export interface PgStatus {
  connected: boolean
  host: string
  port: number
  database: string
  user: string
  readOnly: boolean
  serverVersion?: string
  latencyMs: number
  error?: string
}

export interface TableInfo {
  name: string
  kind: 'table' | 'view' | 'materialized view' | 'partitioned table' | 'foreign table'
  estimatedRows: number
  sizeBytes: number | null
}

export interface SchemaInfo {
  name: string
  tables: TableInfo[]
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
  columns: Array<{ name: string; type: string }>
  limit: number
  offset: number
}

export interface TableRequest {
  schema: string
  table: string
  limit: number
  offset: number
  orderBy?: string
  orderDir?: 'asc' | 'desc'
  filters: Array<{ column: string; value: string }>
}

const post = <T>(path: string, body: unknown) => apiFetch<T>(`/api/postgres${path}`, { method: 'POST', body: JSON.stringify(body) })

export const pgApi = {
  status: () => apiFetch<PgStatus>('/api/postgres/status'),
  schema: () => apiFetch<{ schemas: SchemaInfo[] }>('/api/postgres/schema'),
  table: (request: TableRequest) => post<TableResult>('/table', request),
  query: (sql: string) => post<QueryResult>('/query', { sql }),
  start: () => post<EnsureServiceResult>('/start', {}),
}

export interface Preset {
  id: string
  name: string
  sql: string
}

export const PRESETS_KEY = 'buswatch.postgres.presets'

export const JSON_TYPES = new Set(['json', 'jsonb'])
