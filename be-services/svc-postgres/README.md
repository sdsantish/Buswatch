# svc-postgres

The Databases module: saved connections to PostgreSQL (`pg`), SQL Server / Azure SQL (`mssql`) and MySQL / Azure Database for MySQL (`mysql2`). Runs alone on :4007 and is also mounted in api-gateway.

Each engine is a driver behind the same contract (`drivers/driver.ts`). Identifiers are checked against the engine's catalog and quoted for that engine, values go as parameters, and new names and column types are validated.

| Route (`/api/postgres`) | |
| --- | --- |
| `GET connections` · `POST connections` · `PUT/DELETE connections/:id` | saved connections (`.buswatch-data/database-connections.config.json`), plus engines and type suggestions |
| `GET/PUT state` | workspace export / import of the connections |
| `GET connections/:id/status` · `POST connections/:id/start` | version and latency; Spin up starts the connection's container, or `docker compose up` creates it |
| `GET connections/:id/databases` · `GET …/schemas?database=` · `GET …/columns?database&schema&table` | explorer (columns carry PK, identity, NULL and default) |
| `POST connections/:id/table` | `{ database, schema, table, limit, offset, orderBy, orderDir, filters[] }` |
| `POST connections/:id/query` | free SQL in a database, with the connection's read-only rules and rows capped at `maxRows` |
| `POST/PUT connections/:id/rows` · `POST …/rows/delete` | insert (returns the row) / update / delete by primary key |
| `POST/DELETE connections/:id/databases[/:name]` · `POST …/schemas[/delete]` · `POST …/tables[/delete]` · `POST …/columns[/delete]` | DDL |
| `GET/POST/DELETE config` | hot config: `statementTimeoutMs`, `maxRows`, `composeFile` |

How read-only works on each engine:
- **Writes from the UI** (rows and DDL) answer 403.
- **The SQL console**:
  - PostgreSQL: `BEGIN READ ONLY`.
  - SQL Server: a transaction that is always rolled back, because it has no read-only transactions.
  - MySQL: `START TRANSACTION READ ONLY`, plus a block on statements that commit implicitly (DDL).

Every change is announced as `postgres:changed`. `timestamp` values come back exactly as the engine prints them.
