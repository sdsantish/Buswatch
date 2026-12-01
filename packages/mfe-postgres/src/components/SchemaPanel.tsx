import { useState } from 'react'
import { ChevronDown, ChevronRight, Database, Eye, RefreshCw, Search, Settings2, Table2, X } from 'lucide-react'
import { formatBytes } from '@buswatch/shared-sdk'
import { ErrorBanner, Highlight, Pill, StatusDot, cx } from '@buswatch/shared-sdk/ui'
import type { PgStatus, SchemaInfo } from '../api'

export function SchemaPanel({
  status,
  schemas,
  error,
  loading,
  selected,
  onSelect,
  onRefresh,
  onOpenSettings,
}: {
  status?: PgStatus
  schemas: SchemaInfo[]
  error?: string
  loading: boolean
  selected: { schema: string; table: string } | null
  onSelect: (schema: string, table: string) => void
  onRefresh: () => void
  onOpenSettings: () => void
}) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const q = query.trim().toLowerCase()
  const tableCount = schemas.reduce((sum, schema) => sum + schema.tables.length, 0)

  return (
    <aside className="flex w-[264px] shrink-0 flex-col border-r border-line bg-surface">
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex items-center justify-between">
          <span
            className={cx(
              'flex items-center gap-1 rounded-full border px-1.5 text-[10px] leading-4',
              status?.connected ? 'border-ok-line bg-ok-soft text-ok' : status ? 'border-danger-line bg-danger-soft text-[#FCA5A5]' : 'border-line text-faint',
            )}
            title={status?.error ?? (status ? `PostgreSQL ${status.serverVersion} · ${status.latencyMs} ms` : 'Checking')}
          >
            <StatusDot status={status ? (status.connected ? 'up' : 'down') : 'pending'} />
            {status?.connected ? 'Connected' : status ? 'Disconnected' : 'Checking'}
          </span>
          <span className="flex">
            <button className="icon-btn h-6 w-6" onClick={onRefresh} title="Reload schema and status" aria-label="Reload schema">
              <RefreshCw size={13} className={cx(loading && 'animate-spin')} />
            </button>
            <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Connection settings (applied without restart)" aria-label="PostgreSQL settings">
              <Settings2 size={13} />
            </button>
          </span>
        </div>
        {status && (
          <div className="space-y-0.5 font-mono text-[10px] text-faint">
            <p className="truncate" title={`${status.user}@${status.host}:${status.port}/${status.database}`}>
              <Database size={10} className="mr-1 inline" />
              {status.host}:{status.port}/<span className="text-fg">{status.database}</span>
            </p>
            <p>
              {status.user}
              {status.serverVersion && ` · PG ${status.serverVersion}`}
              {status.connected && ` · ${status.latencyMs} ms`}
              {status.readOnly && ' · read-only runner'}
            </p>
          </div>
        )}
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setQuery('')} placeholder={`Filter ${tableCount} tables`} className="input pl-7 pr-7" spellCheck={false} />
          {query && (
            <button className="icon-btn absolute right-1.5 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => setQuery('')} aria-label="Clear filter">
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <div className="px-1">
            <ErrorBanner>{error}</ErrorBanner>
          </div>
        ) : schemas.length === 0 && !loading ? (
          <p className="px-2 text-[11px] text-faint">{status?.connected ? 'No user tables in this database.' : 'Connect to list the tables.'}</p>
        ) : (
          schemas.map((schema) => {
            const tables = schema.tables.filter((table) => !q || table.name.toLowerCase().includes(q) || `${schema.name}.${table.name}`.toLowerCase().includes(q))
            if (q && tables.length === 0) return null
            const open = q || !collapsed.has(schema.name)
            return (
              <div key={schema.name} className="mb-1">
                <button
                  className="flex h-6 w-full items-center gap-1 px-1 text-left text-[11px] text-muted hover:text-fg"
                  onClick={() =>
                    setCollapsed((current) => {
                      const next = new Set(current)
                      if (next.has(schema.name)) next.delete(schema.name)
                      else next.add(schema.name)
                      return next
                    })
                  }
                  aria-expanded={Boolean(open)}
                >
                  {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <span className="font-mono">{schema.name}</span>
                  <Pill quiet>{schema.tables.length}</Pill>
                </button>
                {open &&
                  tables.map((table) => {
                    const active = selected?.schema === schema.name && selected.table === table.name
                    return (
                      <button
                        key={table.name}
                        onClick={() => onSelect(schema.name, table.name)}
                        title={`${schema.name}.${table.name} · ${table.kind}${table.sizeBytes !== null ? ` · ${formatBytes(table.sizeBytes)}` : ''}`}
                        className={cx('relative flex h-7 w-full items-center gap-1.5 rounded pl-5 pr-1.5 text-left', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}
                      >
                        {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
                        {table.kind === 'view' || table.kind === 'materialized view' ? <Eye size={11} className="shrink-0 text-faint" /> : <Table2 size={11} className="shrink-0 text-faint" />}
                        <span className="min-w-0 flex-1 truncate font-mono text-xs">
                          <Highlight text={table.name} query={q} />
                        </span>
                        <Pill quiet title="Estimated rows (pg_stat / reltuples)">~{table.estimatedRows.toLocaleString()}</Pill>
                      </button>
                    )
                  })}
              </div>
            )
          })
        )}
      </div>
    </aside>
  )
}
