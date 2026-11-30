# PostgreSQL Quick Inspector (@buswatch/svc-postgres)

Backend NestJS service for the Buswatch PostgreSQL data explorer. Exposes endpoints for real-time database schema introspection, table pagination, custom SQL execution with statement timeouts, and global search across all tables.

## Ports & Routes

- **HTTP API**: `http://localhost:4007`
- **Base Path**: `/api/postgres`
- **WebSocket Room**: `postgres`

## Services

### HotConfigService

Persistent configuration storage to `.buswatch-data/postgres.config.json`.

**Key Methods:**
- `initialize()`: Load config from disk on boot
- `getConfig()`: Return current configuration
- `updateConfig(dto)`: Save new config and return status

**Configuration:**
```json
{
  "host": "localhost",
  "port": 5432,
  "database": "mydb",
  "user": "postgres",
  "password": "password",
  "schema": "public"
}
```

### PostgresQueryService

Owns the lifecycle of the `pg.Pool` and executes queries with security controls.

**Key Methods:**
- `initializePool(config)`: Create new Pool from config
- `getSchema(schema)`: Return table names and row counts via `pg_stat_user_tables`
- `getTableData(table, limit, offset)`: Paginated rows with column info
- `executeQuery(sql)`: Run query with 5000ms statement_timeout
- `searchGlobal(term, schema)`: Multi-table ILIKE search (100-row limit)
- `close()`: Close pool on shutdown
- `getConnectionStatus()`: Return connection state and error message

**Security:**
- Table/schema identifiers validated against `[a-zA-Z_][a-zA-Z0-9_]*` and quoted in queries
- 5000ms statement_timeout to prevent long-running queries
- Parameterized queries via `pg.Pool.query(sql, values)`

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/postgres/status` | Connection status |
| `POST` | `/api/postgres/config` | Update config and hot-reload Pool |
| `GET` | `/api/postgres/schema?schema=public` | Tables and columns in schema |
| `GET` | `/api/postgres/tables/:tableName?limit=50&offset=0` | Paginated table data |
| `POST` | `/api/postgres/query` | Execute custom SQL query |
| `GET` | `/api/postgres/search?q=term&schema=public` | Global multi-table search |
| `POST` | `/api/postgres/spinup` | Docker spinup Postgres (pending) |

## Usage Examples

### Get Connection Status
```bash
curl http://localhost:4007/api/postgres/status
```

### Update Configuration
```bash
curl -X POST http://localhost:4007/api/postgres/config \
  -H "Content-Type: application/json" \
  -d '{"host":"db.example.com","port":5432,"database":"prod","user":"app","password":"secret"}'
```

### Get Schema
```bash
curl http://localhost:4007/api/postgres/schema?schema=public
```

### Fetch Table Data
```bash
curl http://localhost:4007/api/postgres/tables/users?limit=50&offset=0
```

### Execute Query
```bash
curl -X POST http://localhost:4007/api/postgres/query \
  -H "Content-Type: application/json" \
  -d '{"sql":"SELECT * FROM users WHERE active = true LIMIT 10"}'
```

### Global Search
```bash
curl http://localhost:4007/api/postgres/search?q=john&schema=public
```

## Development

### Start Dev Server
```bash
pnpm dev:postgres
```

### Build
```bash
pnpm build:postgres
```

### Type Check
```bash
cd be-services/svc-postgres && pnpm typecheck
```

## Integration with API Gateway

The PostgreSQL service is integrated into the development API Gateway (`api-gateway` process). All routes are mounted under `/api/postgres` and share the WebSocket Hub for real-time updates.

For production deployments, `svc-postgres` can run independently with its own `main.ts`.

## Configuration

### Database Connection

Connection parameters are stored in `.buswatch-data/postgres.config.json` and can be updated via the `/api/postgres/config` endpoint without restarting the service.

```json
{
  "host": "localhost",
  "port": 5432,
  "database": "buswatch",
  "user": "postgres",
  "password": "postgres",
  "schema": "public"
}
```

### Statement Timeout

All queries execute with a 5000ms statement timeout to prevent blocking. This is enforced server-side via `SET statement_timeout` in PostgresQueryService.

## Architecture

```
┌─────────────────────────────────┐
│   @buswatch/mfe-postgres        │  Frontend
│   (port 5187, /postgres)        │
└─────────────────────────────────┘
            ↓ HTTP (2000ms timeout)
┌─────────────────────────────────┐
│   @buswatch/svc-postgres        │  Backend
│   (port 4007, /api/postgres)    │
├─────────────────────────────────┤
│ PostgresModule                  │
│ ├─ PostgresController (7 routes)│
│ ├─ HotConfigService             │
│ └─ PostgresQueryService         │
├─────────────────────────────────┤
│ pg.Pool → PostgreSQL             │  Database
│ (5000ms query timeout)          │
└─────────────────────────────────┘
```

## See Also

- [MFE Postgres Frontend](../../packages/mfe-postgres/README.md)
- [Buswatch Documentation](../../README.md)
