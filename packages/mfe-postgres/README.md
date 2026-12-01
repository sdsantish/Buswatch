# @buswatch/mfe-postgres

PG Quick Inspector. Port 5187, route `/postgres`.

- **Schema explorer**: real connection status (host, database, user, server version, latency), plus every user schema and its tables and views with estimated rows (from `pg_stat` / `reltuples`) and size.
- **Table view**: 50 rows per page, sorting by clicking a column, and per-column filters (`col::text ILIKE '%value%'`). Shows the exact SQL and the time the backend measured.
- **Custom SQL**: Ctrl/Cmd+Enter runs the query, which executes inside `BEGIN READ ONLY` unless Settings says otherwise. The row cap is `maxRows`. Presets are saved in `buswatch.postgres.presets` and exported with the workspace.
- **Auto-refresh** every 5 s, in either mode. Useful for watching inserts while you send Service Bus messages.
- **Row inspector**: every column with its type. JSON/JSONB is highlighted. You can copy one field or the whole row as JSON.
- When the database is down, **Start PostgreSQL container** starts the configured container and waits until it accepts queries.
- Deep link: `/postgres?schema=orders&table=events` or `?mode=sql`.
