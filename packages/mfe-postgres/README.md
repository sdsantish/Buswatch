# PostgreSQL Quick Inspector MFE (@buswatch/mfe-postgres)

Frontend microfrontend for real-time PostgreSQL data exploration. Displays a 3-column layout (schema browser, data grid, row inspector) with zero UI placebo—all data comes from live database connections.

## Ports & Routes

- **Dev Server**: `http://localhost:5187`
- **Module Federation Route**: `/postgres`
- **Exposed from Shell**: Via Module Federation in the main shell app

## Architecture

The mfe-postgres follows the **MFE Blueprint Rule**:

```
┌────────────────────────────────────────┐
│   @buswatch/shell (port 5000)          │
│   (Host Container)                     │
├────────────────────────────────────────┤
│ Routes:                                │
│  /postgres ──→ MFE loaded via MF       │
│  /functions ──→ MFE Functions Admin    │
│  /vault ──→ MFE Key Vault              │
│  /infra ──→ MFE Docker & Containers    │
└────────────────────────────────────────┘
            ↓ HTTP (Module Federation)
┌────────────────────────────────────────┐
│   @buswatch/mfe-postgres (port 5187)   │
│   (Remote Container)                   │
├────────────────────────────────────────┤
│ 3-Column Layout:                       │
│ ┌──────┬──────────────┬────────────┐   │
│ │ SCHEMA │ DATAGRID    │ INSPECTOR  │   │
│ │        │             │            │   │
│ │  Tbl1 │ ┌──────────┐│ {JSON}     │   │
│ │  Tbl2 │ │ ID │Name ││ row detail │   │
│ │  ...  │ │ 1  │john ││            │   │
│ │   [ ] │ │ 2  │jane ││            │   │
│ │ REFRESH│ │ ... ... ││ 50ms ⚡    │   │
│ └──────┴──────────────┴────────────┘   │
└────────────────────────────────────────┘
            ↓ HTTP & WebSocket
┌────────────────────────────────────────┐
│   @buswatch/svc-postgres (port 4007)   │
│   (Backend Service)                    │
└────────────────────────────────────────┘
```

## Components

### SchemaExplorer (Left Column)

- **Connection Status Badge**: Shows connected/disconnected + error message
- **Table Search**: Filter tables by name (real-time)
- **Table List**: All tables in schema with row count badge
- **Refresh Button**: Re-load schema metadata

### DataGridViewer (Center Column)

**Two Modes:**

1. **Table View** (tab)
   - Shows paginated table data (default 50 rows/page)
   - Dense formatting: NULL in gray, booleans in blue, JSON formatted
   - Row selection (click row to inspect)
   - Execution time and row count display

2. **Custom SQL** (tab)
   - SQL textarea with Run Query button (Cmd/Ctrl+Enter)
   - Executes query with 5000ms statement_timeout
   - Results displayed in same grid

### RowInspector (Right Column)

- **Selected Row**: Vertical key-value pairs
- **JSON Formatting**: Syntax-highlighted JSONB columns
- **Copy to JSON**: Copy-to-clipboard button
- **Value Rendering**: 
  - `NULL` → gray text
  - `true/false` → blue bold
  - `{...}` → JSON formatted in monospace
  - Other → plaintext

## Services

### PostgresAdminService

HTTP client wrapping the backend API with 2000ms timeout.

```typescript
// Get connection status
await service.getStatus(): ConnectionStatus

// Update config (hot-reload pool)
await service.updateConfig(config): ConnectionStatus

// Get schema metadata
await service.getSchema(schema?): TableInfo[]

// Get paginated table data
await service.getTableData(tableName, limit?, offset?): QueryResult

// Execute custom SQL
await service.executeQuery(sql): QueryResult

// Global multi-table search
await service.searchGlobal(term, schema?): QueryResult

// Docker spinup Postgres
await service.spinupPostgres(): {success, message}
```

## Styling

**Dark Theme**:
- Background: `#090c10` (almost black)
- Cards: `#11151C` (dark gray)
- Accent: `#10B981` (emerald)
- Secondary: `#3B82F6` (blue)
- Text: `#E5E7EB` (light gray)

**Component Classes**:
- `.dark-bg`: Main background
- `.dark-card`: Card/panel styling
- `.text-emerald-400`: Accent text
- `.font-mono`: Code display

## Development

### Start Dev Server
```bash
cd packages/mfe-postgres
pnpm dev
```

Vite will start on `http://localhost:5187` with hot reload.

### Build
```bash
cd packages/mfe-postgres
pnpm build
```

Output: `dist/` for federation remote loading.

### Type Check
```bash
cd packages/mfe-postgres
pnpm typecheck
```

## Module Federation Configuration

**Vite Config** (`vite.config.ts`):
```typescript
federation({
  name: 'mfe-postgres',
  filename: 'remoteEntry.js',
  exposes: { './App': './src/App' },
  shared: {
    react: { singleton: true },
    'react-dom': { singleton: true },
    '@buswatch/shared-sdk': { singleton: true },
  },
})
```

**Registered in** `remotes.json`:
```json
{
  "id": "postgres",
  "name": "@buswatch/mfe-postgres",
  "port": 5187,
  "route": "/postgres"
}
```

## Integration with @buswatch/shared-sdk

Currently supports:
- Shared singletons for React, React-DOM, and shared-sdk itself
- Lucide icons (database, search, settings, etc.)
- Tailwind CSS utilities

Future integrations:
- Deep-link search from Global Correlation Search
- WebSocket room subscriptions for real-time updates
- Settings modal for connection profiles

## Real Data Flow

1. **User opens `/postgres` in shell**
2. **Shell loads MFE from port 5187** (Module Federation)
3. **MFE mounts App component** (3-column layout)
4. **User browses tables** → SchemaExplorer calls `getSchema()` → Backend fetches `pg_stat_user_tables`
5. **User clicks table** → DataGridViewer calls `getTableData()` → Backend paginates rows
6. **User writes SQL** → DataGridViewer calls `executeQuery()` → Backend executes with 5000ms timeout
7. **User clicks row** → RowInspector displays JSON representation

No mock data, no placeholders—everything is real PostgreSQL.

## TypeScript Strict Mode

- `strict: true` in `tsconfig.json`
- `noImplicitAny`, `strictNullChecks`, `strictFunctionTypes` enforced
- Type-only imports with `import type` for decorated signatures

## See Also

- [Backend Service README](../../be-services/svc-postgres/README.md)
- [Buswatch Documentation](../../README.md)
- [MFE Blueprint Rule](../../0%20-%20Docs/blueprints/MFE-BLUEPRINT.md)
