import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { BookmarkPlus, ChevronLeft, ChevronRight, Code2, Columns3, GitBranch, Lock, Play, Plus, RefreshCw, Table2, Trash2, Timer } from 'lucide-react'
import { toast, useStoredState } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, Pill, cx } from '@buswatch/shared-sdk/ui'
import { PRESETS_KEY, dbApi, type Preset, type QueryResult, type TableResult } from '../api'
import { ResultGrid } from './ResultGrid'

export type Mode = 'table' | 'structure' | 'sql' | 'migrations'

const PAGE = 50

export function DataPanel({
  connectionId,
  database,
  readOnly,
  reloadKey,
  mode,
  onMode,
  table,
  connected,
  selectedRow,
  onSelectRow,
  onResult,
  onTableResult,
  onNewRow,
  structure,
  migrations,
}: {
  connectionId: string | null
  database: string | null
  readOnly: boolean
  /** Changes when the data changed elsewhere (row edits, DDL, postgres:changed): the grid reloads quietly. */
  reloadKey: number
  mode: Mode
  onMode: (mode: Mode) => void
  table: { schema: string; table: string } | null
  connected: boolean
  selectedRow: number | null
  onSelectRow: (index: number | null) => void
  onResult: (result: QueryResult | null) => void
  onTableResult: (result: TableResult | null) => void
  onNewRow: () => void
  /** Content of the Structure tab. */
  structure: ReactNode
  /** Content of the Migrations (Liquibase) tab. */
  migrations: ReactNode
}) {
  const [tableResult, setTableResult] = useState<TableResult | null>(null)
  const [sqlResult, setSqlResult] = useState<QueryResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [offset, setOffset] = useState(0)
  const [sort, setSort] = useState<{ column?: string; dir?: 'asc' | 'desc' }>({})
  const [filters, setFilters] = useState<Record<string, string>>({})
  const [sql, setSql] = useStoredState('buswatch.postgres.draft', 'select 1;')
  const [presets, setPresets] = useStoredState<Preset[]>(PRESETS_KEY, [])
  const filterTimer = useRef<number | null>(null)

  // Al cambiar de tabla se reinician orden, filtros y página.
  useEffect(() => {
    setOffset(0)
    setSort({})
    setFilters({})
    setTableResult(null)
    onSelectRow(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table?.schema, table?.table, database, connectionId])

  const loadTable = useCallback(
    async (quiet = false) => {
      if (!table || !connected || !connectionId || !database) return
      if (!quiet) setBusy(true)
      try {
        const result = await dbApi.table(connectionId, {
          database,
          schema: table.schema,
          table: table.table,
          limit: PAGE,
          offset,
          orderBy: sort.column,
          orderDir: sort.dir,
          filters: Object.entries(filters).filter(([, value]) => value).map(([column, value]) => ({ column, value })),
        })
        setTableResult(result)
        setError(null)
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure))
      } finally {
        if (!quiet) setBusy(false)
      }
    },
    [table, connected, offset, sort, filters, connectionId, database],
  )

  // Los filtros esperan a que el usuario deje de escribir.
  useEffect(() => {
    if (mode === 'sql' || mode === 'migrations') return
    if (filterTimer.current) window.clearTimeout(filterTimer.current)
    filterTimer.current = window.setTimeout(() => void loadTable(), 250)
    return () => {
      if (filterTimer.current) window.clearTimeout(filterTimer.current)
    }
  }, [loadTable, mode])

  const runSql = useCallback(
    async (quiet = false) => {
      if (!sql.trim() || !connected || !connectionId || !database) return
      if (!quiet) setBusy(true)
      try {
        const result = await dbApi.query(connectionId, database, sql)
        setSqlResult(result)
        setError(null)
        if (!quiet && result.truncated) toast.warning(`Showing the first ${result.rows.length} rows`, { description: 'maxRows in Settings caps the runner.' })
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure))
      } finally {
        if (!quiet) setBusy(false)
      }
    },
    [sql, connected, connectionId, database],
  )

  // Auto-refresh real cada 5 s (para ver inserciones mientras se prueban mensajes en Service Bus).
  useEffect(() => {
    if (!autoRefresh || mode === 'migrations') return
    const timer = window.setInterval(() => void (mode === 'sql' ? runSql(true) : loadTable(true)), 5000)
    return () => window.clearInterval(timer)
  }, [autoRefresh, mode, loadTable, runSql])

  // Changes made from the inspector, the structure tab or another tab: reload without the spinner.
  const firstReload = useRef(true)
  useEffect(() => {
    if (firstReload.current) {
      firstReload.current = false
      return
    }
    if (mode === 'table' || mode === 'structure') void loadTable(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey])

  const result = mode === 'sql' ? sqlResult : tableResult
  useEffect(() => onResult(result), [result, onResult])
  useEffect(() => onTableResult(tableResult), [tableResult, onTableResult])

  const savePreset = () => {
    const name = window.prompt('Preset name', sql.split('\n')[0].slice(0, 40))
    if (!name) return
    setPresets((current) => [...current, { id: crypto.randomUUID(), name, sql }])
    toast.success(`Preset ${name} saved`)
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="flex rounded border border-line p-0.5" role="tablist">
          {(
            [
              ['table', 'Data', <Table2 key="t" size={12} />],
              ['structure', 'Structure', <Columns3 key="c" size={12} />],
              ['sql', 'SQL', <Code2 key="s" size={12} />],
              ['migrations', 'Migrations', <GitBranch key="m" size={12} />],
            ] as const
          ).map(([id, label, icon]) => (
            <button key={id} role="tab" aria-selected={mode === id} onClick={() => onMode(id)} className={cx('flex h-6 items-center gap-1.5 rounded-sm px-2 text-xs', mode === id ? 'bg-raised text-fg' : 'text-faint hover:text-fg')}>
              {icon} {label}
            </button>
          ))}
        </div>
        {(mode === 'table' || mode === 'structure') && table && <span className="truncate font-mono text-xs text-muted">{table.schema}.{table.table}</span>}
        {(mode === 'sql' || mode === 'migrations') && database && <span className="truncate font-mono text-xs text-muted">{database}</span>}
        {readOnly && (
          <span className="flex items-center gap-1 text-[10px] text-warn" title="Read-only connection: edit it to allow writes">
            <Lock size={10} /> read-only
          </span>
        )}
        <span className={cx('ml-auto flex items-center gap-2', mode === 'migrations' && 'hidden')}>
          {result && (
            <span className="font-mono text-[11px] text-muted" title="Execution time measured by the backend">
              {result.durationMs} ms
            </span>
          )}
          <label className={cx('flex items-center gap-1.5 text-[11px]', autoRefresh ? 'text-ok' : 'text-faint')} title="Re-run every 5 s">
            <input type="checkbox" checked={autoRefresh} onChange={(event) => setAutoRefresh(event.target.checked)} />
            <Timer size={12} /> 5s
          </label>
          {mode === 'table' && table && !readOnly && (
            <button className="btn" onClick={onNewRow} disabled={!connected || !tableResult} title="Insert a row (fields on the right)">
              <Plus size={12} /> Row
            </button>
          )}
          <button className="btn" onClick={() => void (mode === 'sql' ? runSql() : loadTable())} disabled={busy || !connected || (mode !== 'sql' && !table)}>
            <RefreshCw size={12} className={cx(busy && 'animate-spin')} /> Refresh
          </button>
        </span>
      </div>

      {mode === 'sql' && (
        <div className="space-y-2 border-b border-line p-3" onKeyDown={(event) => (event.ctrlKey || event.metaKey) && event.key === 'Enter' && (event.preventDefault(), void runSql())}>
          <textarea className="input h-[120px] resize-y py-2 font-mono text-xs" value={sql} onChange={(event) => setSql(event.target.value)} spellCheck={false} aria-label="SQL" />
          <div className="flex flex-wrap items-center gap-1.5">
            <button className="btn btn-primary" onClick={() => void runSql()} disabled={busy || !connected || !sql.trim()}>
              <Play size={12} /> Run query <span className="kbd ml-1">Ctrl ↵</span>
            </button>
            <button className="btn btn-ghost" onClick={savePreset} disabled={!sql.trim()} title="Save as preset (localStorage, exported with the workspace)">
              <BookmarkPlus size={12} /> Save preset
            </button>
            {presets.map((preset) => (
              <span key={preset.id} className="group inline-flex h-6 items-center rounded-full border border-line pl-2 text-[11px] text-muted hover:text-fg">
                <button onClick={() => setSql(preset.sql)} title={preset.sql}>{preset.name}</button>
                <button className="px-1.5 text-ghost hover:text-[#FCA5A5]" onClick={() => setPresets((current) => current.filter((item) => item.id !== preset.id))} aria-label={`Delete preset ${preset.name}`}>
                  <Trash2 size={10} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="p-3">
          <ErrorBanner>{error}</ErrorBanner>
        </div>
      )}

      {!connected ? (
        <EmptyState icon={<Table2 size={18} />} title="Not connected">The database must be reachable to browse data.</EmptyState>
      ) : mode === 'migrations' ? (
        migrations
      ) : mode !== 'sql' && !table ? (
        <EmptyState icon={<Table2 size={18} />} title="Pick a table">Select a table on the left, or create one with + next to a schema.</EmptyState>
      ) : mode === 'structure' ? (
        structure
      ) : result && result.fields.length > 0 ? (
        <>
          <ResultGrid
            fields={result.fields}
            rows={result.rows}
            selected={selectedRow}
            onSelect={onSelectRow}
            sort={mode === 'table' ? sort : undefined}
            onSort={mode === 'table' ? (column) => setSort((current) => ({ column, dir: current.column === column && current.dir === 'asc' ? 'desc' : 'asc' })) : undefined}
            filters={mode === 'table' ? filters : undefined}
            onFilter={
              mode === 'table'
                ? (column, value) => {
                    setOffset(0)
                    setFilters((current) => ({ ...current, [column]: value }))
                  }
                : undefined
            }
          />
          <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 font-mono text-[10px] text-faint">
            {mode === 'table' && tableResult ? (
              <>
                <span>
                  {tableResult.total === 0 ? 0 : tableResult.offset + 1}–{tableResult.offset + tableResult.rows.length} of {tableResult.total.toLocaleString()}
                </span>
                <button className="icon-btn h-5 w-5" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} aria-label="Previous page">
                  <ChevronLeft size={12} />
                </button>
                <button className="icon-btn h-5 w-5" disabled={tableResult.offset + tableResult.rows.length >= tableResult.total} onClick={() => setOffset(offset + PAGE)} aria-label="Next page">
                  <ChevronRight size={12} />
                </button>
                <span className="truncate text-ghost" title={tableResult.sql}>{tableResult.sql}</span>
              </>
            ) : (
              sqlResult && (
                <>
                  <span>
                    {sqlResult.command} · {sqlResult.rows.length} row(s)
                  </span>
                  {sqlResult.truncated && <Pill tone="warn">truncated</Pill>}
                  {sqlResult.notices.map((notice) => <span key={notice} className="truncate text-warn">{notice}</span>)}
                </>
              )
            )}
          </div>
        </>
      ) : result ? (
        <p className="p-3 font-mono text-xs text-muted">
          {result.command} completed{result.rowCount !== null ? ` · ${result.rowCount} row(s) affected` : ''} · {result.durationMs} ms
        </p>
      ) : null}
    </main>
  )
}
