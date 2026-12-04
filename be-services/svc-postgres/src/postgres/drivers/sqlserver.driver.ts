import sql from 'mssql';
import {
  checkColumns,
  checkColumnsExist,
  checkKey,
  elapsed,
  likePattern,
  plainRow,
  translate,
  type ColumnInfo,
  type ColumnSpec,
  type ConnectionSettings,
  type DbDriver,
  type DriverOptions,
  type QueryResult,
  type RowValues,
  type RowsRequest,
  type RowsResult,
  type SchemaInfo,
  type SchemaObject,
} from './driver.js';

const q = (name: string) => `[${name.replace(/]/g, ']]')}]`;

/** Type name of a result column: varchar(50), decimal(18,2), int… */
function typeName(column: sql.IColumnMetadata[string]): string {
  const type = column.type as { declaration?: string; name?: string };
  const base = (type.declaration ?? type.name ?? 'unknown').toLowerCase();
  if (/char|binary/.test(base)) return `${base}(${column.length === -1 || column.length > 8000 ? 'max' : column.length})`;
  if (/decimal|numeric/.test(base) && column.precision) return `${base}(${column.precision},${column.scale ?? 0})`;
  return base;
}

/** Functions, procedures, DML triggers, indexes and sequences of user schemas. */
const SQLSERVER_OBJECTS = `
  SELECT s.name AS [schema],
         CASE WHEN o.type IN ('P','PC') THEN 'procedure' ELSE 'function' END AS kind,
         o.name, NULL AS tbl,
         CASE RTRIM(o.type) WHEN 'FN' THEN 'scalar' WHEN 'FS' THEN 'scalar (CLR)' WHEN 'IF' THEN 'inline table' WHEN 'TF' THEN 'table' WHEN 'FT' THEN 'table (CLR)' WHEN 'PC' THEN 'CLR' END AS detail
    FROM sys.objects o JOIN sys.schemas s ON s.schema_id = o.schema_id
   WHERE o.type IN ('FN','IF','TF','FS','FT','P','PC') AND o.is_ms_shipped = 0
  UNION ALL
  SELECT s.name, 'trigger', t.name, p.name,
         CASE WHEN t.is_instead_of_trigger = 1 THEN 'INSTEAD OF ' ELSE 'AFTER ' END +
         ISNULL(STUFF((SELECT ' OR ' + e.type_desc FROM sys.trigger_events e WHERE e.object_id = t.object_id FOR XML PATH('')), 1, 4, ''), '') +
         CASE WHEN t.is_disabled = 1 THEN ' · disabled' ELSE '' END
    FROM sys.triggers t JOIN sys.objects p ON p.object_id = t.parent_id JOIN sys.schemas s ON s.schema_id = p.schema_id
   WHERE t.parent_class = 1 AND t.is_ms_shipped = 0
  UNION ALL
  SELECT s.name, 'index', i.name, o.name,
         CASE WHEN i.is_primary_key = 1 THEN 'primary key · ' WHEN i.is_unique = 1 THEN 'unique · ' ELSE '' END + LOWER(i.type_desc) + ' (' +
         ISNULL(STUFF((SELECT ', ' + c.name FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                        WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
                        ORDER BY ic.key_ordinal FOR XML PATH('')), 1, 2, ''), '') + ')'
    FROM sys.indexes i JOIN sys.objects o ON o.object_id = i.object_id JOIN sys.schemas s ON s.schema_id = o.schema_id
   WHERE i.name IS NOT NULL AND o.type IN ('U','V') AND o.is_ms_shipped = 0
  UNION ALL
  SELECT s.name, 'sequence', sq.name, NULL, TYPE_NAME(sq.user_type_id)
    FROM sys.sequences sq JOIN sys.schemas s ON s.schema_id = sq.schema_id
  ORDER BY 1, 2, 3`;

/** SQL Server, and Azure SQL Database with the same driver (ssl = encrypt). */
export class SqlServerDriver implements DbDriver {
  readonly engine = 'sqlserver' as const;
  readonly supportsSchemas = true;
  readonly types = ['int', 'bigint', 'nvarchar(255)', 'nvarchar(max)', 'varchar(255)', 'bit', 'decimal(18,2)', 'datetime2', 'date', 'uniqueidentifier', 'varbinary(max)', 'smallint', 'float'];
  private readonly pools = new Map<string, Promise<sql.ConnectionPool>>();

  constructor(
    private readonly settings: ConnectionSettings,
    private readonly options: DriverOptions,
  ) {}

  private get target() {
    return `SQL Server ${this.settings.host}:${this.settings.port}`;
  }

  private pool(database = this.settings.database): Promise<sql.ConnectionPool> {
    let pool = this.pools.get(database);
    if (!pool) {
      const created = new sql.ConnectionPool({
        server: this.settings.host,
        port: this.settings.port,
        user: this.settings.user,
        password: this.settings.password,
        database,
        options: { encrypt: this.settings.ssl, trustServerCertificate: true, appName: 'buswatch' },
        connectionTimeout: 5000,
        requestTimeout: this.options.statementTimeoutMs,
        pool: { max: 4, idleTimeoutMillis: 30_000 },
      });
      created.on('error', () => undefined);
      pool = created.connect().catch((error: unknown) => {
        this.pools.delete(database);
        throw error;
      });
      this.pools.set(database, pool);
    }
    return pool;
  }

  private async request<T>(database: string, task: (request: sql.Request, pool: sql.ConnectionPool) => Promise<T>): Promise<T> {
    try {
      const pool = await this.pool(database);
      return await task(pool.request(), pool);
    } catch (error) {
      translate(error, this.target);
    }
  }

  private bind(request: sql.Request, values: unknown[]): void {
    values.forEach((value, index) => request.input(`p${index}`, value === undefined ? null : value));
  }

  async version(): Promise<string> {
    return this.request(this.settings.database, async (request) => {
      const { recordset } = await request.query<{ version: string; edition: string }>("SELECT CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(64)) AS version, CAST(SERVERPROPERTY('Edition') AS nvarchar(128)) AS edition");
      return `${recordset[0].version} (${recordset[0].edition})`;
    });
  }

  async databases(): Promise<string[]> {
    return this.request(this.settings.database, async (request) => {
      const { recordset } = await request.query<{ name: string }>("SELECT name FROM sys.databases WHERE name NOT IN ('tempdb','model','msdb') AND state_desc = 'ONLINE' ORDER BY CASE WHEN name = 'master' THEN 1 ELSE 0 END, name");
      return recordset.map((row) => row.name);
    });
  }

  async schemas(database: string): Promise<SchemaInfo[]> {
    return this.request(database, async (request, pool) => {
      const { recordset } = await request.query<{ schema: string; name: string | null; type: string | null; rows: number | null; bytes: number | null }>(`
        SELECT s.name AS [schema], o.name AS name, RTRIM(o.type) AS type,
               (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = o.object_id AND p.index_id IN (0, 1)) AS rows,
               (SELECT SUM(ps.used_page_count) * 8192 FROM sys.dm_db_partition_stats ps WHERE ps.object_id = o.object_id) AS bytes
        FROM sys.schemas s
        LEFT JOIN sys.objects o ON o.schema_id = s.schema_id AND o.type IN ('U','V') AND o.is_ms_shipped = 0
        WHERE s.name NOT IN ('sys','INFORMATION_SCHEMA','guest') AND s.name NOT LIKE 'db[_]%'
        ORDER BY s.name, o.name`);
      const schemas = new Map<string, SchemaInfo>();
      for (const row of recordset) {
        const schema = schemas.get(row.schema) ?? { name: row.schema, tables: [], objects: [] };
        if (row.name) schema.tables.push({ name: row.name, kind: row.type === 'V' ? 'view' : 'table', estimatedRows: Number(row.rows ?? 0), sizeBytes: row.type === 'V' ? null : Number(row.bytes ?? 0) });
        schemas.set(row.schema, schema);
      }
      const { recordset: objects } = await pool.request().query<{ schema: string; kind: SchemaObject['kind']; name: string; tbl: string | null; detail: string | null }>(SQLSERVER_OBJECTS);
      for (const row of objects) {
        schemas.get(row.schema)?.objects.push({ kind: row.kind, name: row.name, ...(row.tbl ? { table: row.tbl } : {}), ...(row.detail ? { detail: row.detail } : {}) });
      }
      return [...schemas.values()];
    });
  }

  private async columnsWith(pool: sql.ConnectionPool, schema: string, table: string): Promise<ColumnInfo[]> {
    const request = pool.request();
    request.input('schema', schema);
    request.input('table', table);
    const { recordset } = await request.query<{ name: string; type: string; length: number; precision: number; scale: number; nullable: boolean; def: string | null; pk: number; identity: boolean }>(`
      SELECT c.name, t.name AS type, c.max_length AS length, c.precision, c.scale, c.is_nullable AS nullable,
             dc.definition AS def, c.is_identity AS [identity],
             CASE WHEN EXISTS (SELECT 1 FROM sys.indexes i JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
                               WHERE i.object_id = c.object_id AND i.is_primary_key = 1 AND ic.column_id = c.column_id) THEN 1 ELSE 0 END AS pk
      FROM sys.columns c
      JOIN sys.types t ON t.user_type_id = c.user_type_id
      LEFT JOIN sys.default_constraints dc ON dc.parent_object_id = c.object_id AND dc.parent_column_id = c.column_id
      WHERE c.object_id = OBJECT_ID(QUOTENAME(@schema) + '.' + QUOTENAME(@table))
      ORDER BY c.column_id`);
    if (!recordset.length) throw new Error(`${schema}.${table} does not exist or has no columns`);
    return recordset.map((row) => {
      let type = row.type;
      if (/^(n?var)?char$|^(var)?binary$/.test(type)) type += `(${row.length === -1 ? 'max' : type.startsWith('n') ? row.length / 2 : row.length})`;
      else if (/^(decimal|numeric)$/.test(type)) type += `(${row.precision},${row.scale})`;
      return { name: row.name, type, nullable: row.nullable, defaultValue: row.def, primaryKey: row.pk === 1, identity: row.identity };
    });
  }

  columns(database: string, schema: string, table: string): Promise<ColumnInfo[]> {
    return this.request(database, (_request, pool) => this.columnsWith(pool, schema, table));
  }

  private shape(result: sql.IResult<Record<string, unknown>>, started: number, limit: number, notices: string[], command: string): QueryResult {
    const sets = (result.recordsets as Array<sql.IRecordSet<Record<string, unknown>>>) ?? [];
    const set = [...sets].reverse().find((item) => Object.keys(item.columns ?? {}).length) ?? sets[sets.length - 1];
    const rows = set ? [...set] : [];
    const columns = set ? Object.values(set.columns ?? {}).sort((a, b) => a.index - b.index) : [];
    const affected = result.rowsAffected?.reduce((sum, value) => sum + value, 0) ?? null;
    return {
      command,
      rowCount: set ? rows.length : affected,
      fields: columns.map((column) => ({ name: column.name, dataType: typeName(column) })),
      rows: rows.slice(0, limit).map(plainRow),
      durationMs: elapsed(started),
      truncated: rows.length > limit,
      notices,
    };
  }

  rows(database: string, request: RowsRequest): Promise<RowsResult> {
    return this.request(database, async (_unused, pool) => {
      const columns = await this.columnsWith(pool, request.schema, request.table);
      const filters = request.filters.filter((filter) => filter.value !== '');
      checkColumnsExist(columns, [...filters.map((filter) => filter.column), ...(request.orderBy ? [request.orderBy] : [])]);
      const relation = `${q(request.schema)}.${q(request.table)}`;
      const where = filters.map((filter, index) => `CAST(${q(filter.column)} AS nvarchar(max)) LIKE @p${index} ESCAPE '\\'`);
      const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
      const order = request.orderBy ? `${q(request.orderBy)} ${request.orderDir === 'desc' ? 'DESC' : 'ASC'}` : '(SELECT NULL)';
      const text = `SELECT * FROM ${relation}${whereSql} ORDER BY ${order} OFFSET ${request.offset} ROWS FETCH NEXT ${request.limit} ROWS ONLY`;
      const params = filters.map((filter) => likePattern(filter.value));
      const page = pool.request();
      this.bind(page, params);
      const started = performance.now();
      const result = await page.query<Record<string, unknown>>(text);
      const shaped = this.shape(result, started, request.limit, [], 'SELECT');
      const counter = pool.request();
      this.bind(counter, params);
      const count = await counter.query<{ total: number }>(`SELECT COUNT_BIG(*) AS total FROM ${relation}${whereSql}`);
      return { ...shaped, sql: text, total: Number(count.recordset[0].total), columns, limit: request.limit, offset: request.offset };
    });
  }

  /**
   * SQL Server has no read-only transactions: on a read-only connection the batch runs inside a transaction
   * that is always rolled back, so nothing persists (DDL that cannot run in a transaction fails).
   */
  run(database: string, text: string, readOnly: boolean): Promise<QueryResult> {
    return this.request(database, async (_unused, pool) => {
      const notices: string[] = [];
      const command = /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase() ?? '';
      const started = performance.now();
      if (!readOnly) {
        const request = pool.request();
        request.on('info', (info: { message?: string }) => info.message && notices.push(info.message));
        const result = await request.batch<Record<string, unknown>>(text);
        return this.shape(result, started, this.options.maxRows, notices, command);
      }
      const transaction = new sql.Transaction(pool);
      await transaction.begin();
      try {
        const request = new sql.Request(transaction);
        request.on('info', (info: { message?: string }) => info.message && notices.push(info.message));
        const result = await request.batch<Record<string, unknown>>(text);
        notices.push('Read-only connection: the batch ran inside a transaction that was rolled back');
        return this.shape(result, started, this.options.maxRows, notices, command);
      } finally {
        await transaction.rollback().catch(() => undefined);
      }
    });
  }

  async insert(database: string, schema: string, table: string, values: RowValues) {
    return this.request(database, async (request, pool) => {
      const columns = await this.columnsWith(pool, schema, table);
      const names = Object.keys(values);
      checkColumnsExist(columns, names);
      this.bind(request, names.map((name) => values[name]));
      const relation = `${q(schema)}.${q(table)}`;
      const text = names.length
        ? `INSERT INTO ${relation} (${names.map(q).join(', ')}) OUTPUT INSERTED.* VALUES (${names.map((_, index) => `@p${index}`).join(', ')})`
        : `INSERT INTO ${relation} OUTPUT INSERTED.* DEFAULT VALUES`;
      const { recordset } = await request.query<Record<string, unknown>>(text);
      return recordset?.[0] ? plainRow(recordset[0]) : null;
    });
  }

  async update(database: string, schema: string, table: string, key: RowValues, values: RowValues) {
    return this.request(database, async (request, pool) => {
      const columns = await this.columnsWith(pool, schema, table);
      const primary = checkKey(columns, key, `${schema}.${table}`);
      const names = Object.keys(values);
      checkColumnsExist(columns, names);
      if (!names.length) return 0;
      this.bind(request, [...names.map((name) => values[name]), ...primary.map((name) => key[name])]);
      const text = `UPDATE ${q(schema)}.${q(table)} SET ${names.map((name, index) => `${q(name)} = @p${index}`).join(', ')} WHERE ${primary.map((name, index) => `${q(name)} = @p${names.length + index}`).join(' AND ')}`;
      return (await request.query(text)).rowsAffected[0] ?? 0;
    });
  }

  async remove(database: string, schema: string, table: string, key: RowValues) {
    return this.request(database, async (request, pool) => {
      const columns = await this.columnsWith(pool, schema, table);
      const primary = checkKey(columns, key, `${schema}.${table}`);
      this.bind(request, primary.map((name) => key[name]));
      const text = `DELETE FROM ${q(schema)}.${q(table)} WHERE ${primary.map((name, index) => `${q(name)} = @p${index}`).join(' AND ')}`;
      return (await request.query(text)).rowsAffected[0] ?? 0;
    });
  }

  async createDatabase(name: string) {
    await this.request('master', (request) => request.batch(`CREATE DATABASE ${q(name)}`));
  }

  async dropDatabase(name: string) {
    const pool = this.pools.get(name);
    this.pools.delete(name);
    await pool?.then((item) => item.close()).catch(() => undefined);
    // SINGLE_USER WITH ROLLBACK IMMEDIATE closes the other sessions, as dropping from the portal expects.
    await this.request('master', (request) => request.batch(`ALTER DATABASE ${q(name)} SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ${q(name)};`));
  }

  async createSchema(database: string, name: string) {
    await this.request(database, (request) => request.batch(`CREATE SCHEMA ${q(name)}`));
  }

  async dropSchema(database: string, name: string) {
    // SQL Server only drops empty schemas: the error names what is still inside.
    await this.request(database, (request) => request.batch(`DROP SCHEMA ${q(name)}`));
  }

  private columnSql(column: ColumnSpec): string {
    return [
      q(column.name),
      column.type.trim(),
      column.identity ? 'IDENTITY(1,1)' : '',
      column.nullable && !column.primaryKey ? 'NULL' : 'NOT NULL',
      column.defaultValue?.trim() && !column.identity ? `DEFAULT ${column.defaultValue.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  async createTable(database: string, schema: string, name: string, columns: ColumnSpec[]) {
    checkColumns(columns);
    const primary = columns.filter((column) => column.primaryKey).map((column) => q(column.name));
    const body = [...columns.map((column) => this.columnSql(column)), ...(primary.length ? [`PRIMARY KEY (${primary.join(', ')})`] : [])];
    await this.request(database, (request) => request.batch(`CREATE TABLE ${q(schema)}.${q(name)} (\n  ${body.join(',\n  ')}\n)`));
  }

  async dropTable(database: string, schema: string, table: string) {
    await this.request(database, async (request, pool) => {
      request.input('name', `${q(schema)}.${q(table)}`);
      const { recordset } = await request.query<{ type: string }>('SELECT RTRIM(type) AS type FROM sys.objects WHERE object_id = OBJECT_ID(@name)');
      const kind = recordset[0]?.type === 'V' ? 'VIEW' : 'TABLE';
      await pool.request().batch(`DROP ${kind} ${q(schema)}.${q(table)}`);
    });
  }

  async addColumn(database: string, schema: string, table: string, column: ColumnSpec) {
    checkColumns([column]);
    await this.request(database, (request) => request.batch(`ALTER TABLE ${q(schema)}.${q(table)} ADD ${this.columnSql({ ...column, primaryKey: false })}`));
  }

  async dropColumn(database: string, schema: string, table: string, column: string) {
    await this.request(database, async (request, pool) => {
      checkColumnsExist(await this.columnsWith(pool, schema, table), [column]);
      // A column with a DEFAULT constraint cannot be dropped until the constraint is.
      request.input('object', `${q(schema)}.${q(table)}`);
      request.input('column', column);
      const { recordset } = await request.query<{ name: string }>(
        'SELECT dc.name FROM sys.default_constraints dc JOIN sys.columns c ON c.object_id = dc.parent_object_id AND c.column_id = dc.parent_column_id WHERE dc.parent_object_id = OBJECT_ID(@object) AND c.name = @column',
      );
      const drops = recordset.map((row) => `ALTER TABLE ${q(schema)}.${q(table)} DROP CONSTRAINT ${q(row.name)};`).join(' ');
      await pool.request().batch(`${drops} ALTER TABLE ${q(schema)}.${q(table)} DROP COLUMN ${q(column)};`);
    });
  }

  async close() {
    const pools = [...this.pools.values()];
    this.pools.clear();
    await Promise.all(pools.map((pool) => pool.then((item) => item.close()).catch(() => undefined)));
  }
}
