import { Injectable, Logger } from '@nestjs/common'
import { Pool, Client } from 'pg'
import type { PostgresConfig, TableInfo, ColumnInfo, QueryResult, ConnectionStatus } from '../types.js'

@Injectable()
export class PostgresQueryService {
  private logger = new Logger('PostgresQueryService')
  private pool: Pool | null = null
  private currentConfig: PostgresConfig | null = null

  async initializePool(config: PostgresConfig): Promise<ConnectionStatus> {
    try {
      // Close existing pool
      if (this.pool) {
        await this.pool.end()
      }

      this.currentConfig = config
      this.pool = new Pool({
        host: config.host,
        port: config.port,
        database: config.database,
        user: config.user,
        password: config.password,
      })

      // Test connection
      const client = await this.pool.connect()
      await client.query('SELECT NOW()')
      client.release()

      this.logger.log(
        `Connected to PostgreSQL: ${config.host}:${config.port}/${config.database}`
      )
      return {
        connected: true,
        host: config.host,
        port: config.port,
        database: config.database,
      }
    } catch (err) {
      this.pool = null
      this.logger.error('Failed to connect to PostgreSQL', err)
      return {
        connected: false,
        error: err instanceof Error ? err.message : 'Unknown error',
      }
    }
  }

  getConnectionStatus(): ConnectionStatus {
    if (!this.pool || !this.currentConfig) {
      return { connected: false }
    }
    return {
      connected: true,
      host: this.currentConfig.host,
      port: this.currentConfig.port,
      database: this.currentConfig.database,
    }
  }

  async getSchema(schema: string = 'public'): Promise<TableInfo[]> {
    if (!this.pool) throw new Error('Not connected to database')

    const query = `
      SELECT 
        t.tablename,
        (SELECT n_live_tup FROM pg_stat_user_tables WHERE relname = t.tablename) as row_count
      FROM pg_tables t
      WHERE t.schemaname = $1
      ORDER BY t.tablename
    `

    const result = await this.pool.query(query, [schema])
    const tables: TableInfo[] = []

    for (const row of result.rows) {
      const columnsResult = await this.pool.query(
        `
        SELECT 
          column_name,
          data_type,
          is_nullable,
          column_name IN (
            SELECT a.attname 
            FROM pg_index i 
            JOIN pg_attribute a ON a.attrelid = i.indrelid 
            AND a.attnum = ANY(i.indkey) 
            WHERE i.indisprimary 
            AND i.indrelid = $1::regclass
          ) as is_primary_key
        FROM information_schema.columns
        WHERE table_schema = $2 AND table_name = $3
        ORDER BY ordinal_position
      `,
        [row.tablename, schema, row.tablename]
      )

      tables.push({
        name: row.tablename,
        rowCount: parseInt(row.row_count || '0', 10),
        columns: columnsResult.rows.map((col) => ({
          name: col.column_name,
          dataType: col.data_type,
          nullable: col.is_nullable === 'YES',
          isPrimaryKey: col.is_primary_key,
        })),
      })
    }

    return tables
  }

  async getTableData(
    tableName: string,
    limit: number = 50,
    offset: number = 0
  ): Promise<QueryResult> {
    if (!this.pool) throw new Error('Not connected to database')

    // Sanitize table name
    const sanitized = this.sanitizeIdentifier(tableName)
    const startTime = Date.now()

    const query = `SELECT * FROM ${sanitized} LIMIT $1 OFFSET $2`
    const result = await this.pool.query(query, [limit, offset])

    return {
      rows: result.rows,
      rowCount: result.rows.length,
      executionTimeMs: Date.now() - startTime,
    }
  }

  async executeQuery(sql: string): Promise<QueryResult> {
    if (!this.pool) throw new Error('Not connected to database')

    const startTime = Date.now()

    // Add statement timeout for security
    const withTimeout = `SET statement_timeout TO 5000; ${sql}`

    try {
      const result = await this.pool.query(withTimeout)
      return {
        rows: result.rows || [],
        rowCount: result.rowCount || result.rows?.length || 0,
        executionTimeMs: Date.now() - startTime,
      }
    } catch (err) {
      this.logger.error('Query execution error', err)
      throw err
    }
  }

  async searchGlobal(searchTerm: string, schema: string = 'public'): Promise<QueryResult> {
    if (!this.pool) throw new Error('Not connected to database')

    const startTime = Date.now()
    const sanitizedTerm = `%${searchTerm}%`

    // Search across all text columns in all tables
    const query = `
      SELECT schemaname, tablename, column_name 
      FROM information_schema.columns 
      WHERE table_schema = $1 
      AND data_type IN ('character varying', 'text', 'uuid')
      LIMIT 20
    `

    const columnsResult = await this.pool.query(query, [schema])
    const allResults: Record<string, any>[] = []

    for (const col of columnsResult.rows) {
      try {
        const searchQuery = `
          SELECT * FROM "${col.tablename}" 
          WHERE "${col.column_name}"::text ILIKE $1 
          LIMIT 10
        `
        const result = await this.pool.query(searchQuery, [sanitizedTerm])
        allResults.push(...result.rows)
      } catch (err) {
        this.logger.warn(`Search failed in ${col.tablename}.${col.column_name}`)
      }
    }

    return {
      rows: allResults.slice(0, 100),
      rowCount: allResults.length,
      executionTimeMs: Date.now() - startTime,
    }
  }

  private sanitizeIdentifier(identifier: string): string {
    // Validate identifier against allowed pattern
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
      throw new Error(`Invalid table name: ${identifier}`)
    }
    return `"${identifier}"`
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end()
      this.pool = null
      this.logger.log('Closed PostgreSQL connection pool')
    }
  }
}
