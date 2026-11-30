export interface PostgresConfig {
  host: string
  port: number
  database: string
  user: string
  password: string
  schema: string
}

export interface TableInfo {
  name: string
  rowCount: number
  columns: ColumnInfo[]
}

export interface ColumnInfo {
  name: string
  dataType: string
  nullable: boolean
  isPrimaryKey: boolean
}

export interface QueryResult {
  rows: Record<string, any>[]
  rowCount: number
  executionTimeMs: number
}

export interface ConnectionStatus {
  connected: boolean
  host?: string
  port?: number
  database?: string
  error?: string
}
