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

export class PostgresAdminService {
  private readonly baseUrl: string
  private readonly timeout: number

  constructor(baseUrl: string = 'http://localhost:4007', timeout: number = 5000) {
    this.baseUrl = baseUrl
    this.timeout = timeout
  }

  private async fetchWithTimeout<T>(
    endpoint: string,
    options?: RequestInit
  ): Promise<T> {
    const signal = AbortSignal.timeout(this.timeout)
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      signal,
    })
    if (!response.ok) {
      throw new Error(`${response.status}: ${response.statusText}`)
    }
    return response.json()
  }

  async getSchema(): Promise<TableInfo[]> {
    return this.fetchWithTimeout<TableInfo[]>('/api/postgres/schema')
  }

  async getTable(tableName: string, limit: number = 50, offset: number = 0): Promise<QueryResult> {
    const params = new URLSearchParams({ limit: limit.toString(), offset: offset.toString() })
    return this.fetchWithTimeout<QueryResult>(
      `/api/postgres/tables/${encodeURIComponent(tableName)}?${params}`
    )
  }

  async executeQuery(sql: string): Promise<QueryResult> {
    return this.fetchWithTimeout<QueryResult>('/api/postgres/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql }),
    })
  }

  async getConnectionStatus(): Promise<ConnectionStatus> {
    return this.fetchWithTimeout<ConnectionStatus>('/api/postgres/status')
  }

  async updateConfig(config: PostgresConfig): Promise<ConnectionStatus> {
    return this.fetchWithTimeout<ConnectionStatus>('/api/postgres/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    })
  }

  async spinUpPostgres(): Promise<{ success: boolean; message: string }> {
    return this.fetchWithTimeout<{ success: boolean; message: string }>(
      '/api/postgres/spinup',
      { method: 'POST' }
    )
  }

  async searchGlobal(searchTerm: string): Promise<QueryResult> {
    const params = new URLSearchParams({ q: searchTerm })
    return this.fetchWithTimeout<QueryResult>(`/api/postgres/search?${params}`)
  }
}

export const postgresAdminService = new PostgresAdminService()
