import { useState } from 'react'
import { ChevronDown, ChevronRight, Database, Eye, FolderPlus, Hash, KeyRound, Layers, Lock, Pencil, Plus, RefreshCw, Search, Settings2, SquareFunction, Table2, Trash2, Workflow, X, Zap, type LucideIcon } from 'lucide-react'
import { formatBytes } from '@buswatch/shared-sdk'
import { ErrorBanner, Highlight, Pill, StatusDot, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { ENGINE_SHORT, type Connection, type ConnectionStatus, type SchemaInfo, type SchemaObjectKind, type TableInfo } from '../api'

/** Explorer groups inside a schema, in display order. Indexes and sequences start collapsed: they are numerous and rarely needed. */
const SECTIONS: Array<{ id: string; label: string; icon: LucideIcon; defaultOpen: boolean; relations?: Array<TableInfo['kind']>; object?: SchemaObjectKind }> = [
  { id: 'tables', label: 'Tables', icon: Table2, defaultOpen: true, relations: ['table', 'partitioned table', 'foreign table'] },
  { id: 'views', label: 'Views', icon: Eye, defaultOpen: true, relations: ['view', 'materialized view'] },
  { id: 'functions', label: 'Functions', icon: SquareFunction, defaultOpen: true, object: 'function' },
  { id: 'procedures', label: 'Procedures', icon: Workflow, defaultOpen: true, object: 'procedure' },
  { id: 'triggers', label: 'Triggers', icon: Zap, defaultOpen: true, object: 'trigger' },
  { id: 'indexes', label: 'Indexes', icon: KeyRound, defaultOpen: false, object: 'index' },
  { id: 'sequences', label: 'Sequences', icon: Hash, defaultOpen: false, object: 'sequence' },
]

export function ExplorerPanel({
  connections,
  connection,
  status,
  databases,
  database,
  schemas,
  error,
  loading,
  selected,
  onConnection,
  onNewConnection,
  onEditConnection,
  onOpenSettings,
  onRefresh,
  onDatabase,
  onCreateDatabase,
  onDropDatabase,
  onSelect,
  onCreateSchema,
  onDropSchema,
  onCreateTable,
  onDropTable,
}: {
  connections: Connection[]
  connection: Connection | null
  status?: ConnectionStatus
  databases: string[]
  database: string | null
  schemas: SchemaInfo[]
  error?: string
  loading: boolean
  selected: { schema: string; table: string } | null
  onConnection: (id: string) => void
  onNewConnection: () => void
  onEditConnection: () => void
  onOpenSettings: () => void
  onRefresh: () => void
  onDatabase: (name: string) => void
  onCreateDatabase: () => void
  onDropDatabase: () => void
  onSelect: (schema: string, table: string) => void
  onCreateSchema: () => void
  onDropSchema: (schema: string) => void
  onCreateTable: (schema: string) => void
  onDropTable: (schema: string, table: string) => void
}) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  /** Sections (schema::id) flipped from their default open state. */
  const [toggled, setToggled] = useState<Set<string>>(new Set())
  const q = query.trim().toLowerCase()
  const objectCount = schemas.reduce((sum, schema) => sum + schema.tables.length + schema.objects.length, 0)
  const writable = Boolean(connection && !connection.readOnly && status?.connected)

  return (
    <SidePanel id="postgres.ExplorerPanel" side="left" defaultWidth={280} className="flex flex-col border-r border-line bg-surface">
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex items-center justify-between">
          <span className="label">Connection</span>
          <span className="flex">
            <button className="icon-btn h-6 w-6" onClick={onRefresh} title="Reload" aria-label="Reload">
              <RefreshCw size={13} className={cx(loading && 'animate-spin')} />
            </button>
            <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Timeouts and row limit (applied without restart)" aria-label="Database settings">
              <Settings2 size={13} />
            </button>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <select className="input h-8 min-w-0 flex-1" value={connection?.id ?? ''} onChange={(event) => onConnection(event.target.value)} aria-label="Connection">
            {connections.map((item) => (
              <option key={item.id} value={item.id}>
                {ENGINE_SHORT[item.engine]} · {item.name}
              </option>
            ))}
          </select>
          <button className="icon-btn h-8 w-8" onClick={onEditConnection} disabled={!connection} title="Edit connection" aria-label="Edit connection">
            <Pencil size={13} />
          </button>
          <button className="icon-btn h-8 w-8" onClick={onNewConnection} title="New connection" aria-label="New connection">
            <Plus size={14} />
          </button>
        </div>
        {connection && (
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-faint">
            <StatusDot status={status ? (status.connected ? 'up' : 'down') : 'pending'} />
            <span className="min-w-0 flex-1 truncate" title={status?.error ?? `${connection.user}@${connection.host}:${connection.port}`}>
              {connection.host}:{connection.port}
              {status?.connected && ` · ${status.version?.split(' ')[0]} · ${status.latencyMs} ms`}
            </span>
            {connection.readOnly && (
              <span className="flex items-center gap-0.5 text-warn" title="Read-only connection">
                <Lock size={10} /> read-only
              </span>
            )}
          </div>
        )}

        {status?.connected && (
          <>
            <div className="flex items-center gap-1 pt-1">
              <Database size={12} className="shrink-0 text-faint" />
              <select className="input h-8 min-w-0 flex-1 font-mono text-[11px]" value={database ?? ''} onChange={(event) => onDatabase(event.target.value)} aria-label="Database">
                {databases.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <button className="icon-btn h-8 w-8" disabled={!writable} onClick={onCreateDatabase} title={writable ? 'New database' : 'Read-only connection'} aria-label="New database">
                <Plus size={13} />
              </button>
              <button className="icon-btn h-8 w-8" disabled={!writable || !database} onClick={onDropDatabase} title={writable ? `Drop ${database}` : 'Read-only connection'} aria-label="Drop database">
                <Trash2 size={12} />
              </button>
            </div>
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setQuery('')} placeholder={`Filter ${objectCount} objects`} className="input pl-7 pr-7" spellCheck={false} />
              {query && (
                <button className="icon-btn absolute right-1.5 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => setQuery('')} aria-label="Clear filter">
                  <X size={12} />
                </button>
              )}
            </div>
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {error ? (
          <div className="px-1">
            <ErrorBanner>{error}</ErrorBanner>
          </div>
        ) : !status?.connected ? (
          <p className="px-2 text-[11px] text-faint">{status ? 'Not connected.' : 'Checking the connection…'}</p>
        ) : (
          <>
            {connection?.supportsSchemas && (
              <div className="mb-1 flex items-center justify-between px-1">
                <span className="label">Schemas</span>
                <button className="icon-btn h-6 w-6" disabled={!writable} onClick={onCreateSchema} title={writable ? 'New schema' : 'Read-only connection'} aria-label="New schema">
                  <FolderPlus size={12} />
                </button>
              </div>
            )}
            {schemas.length === 0 && !loading && <p className="px-2 text-[11px] text-faint">Nothing in this database yet.</p>}
            {schemas.map((schema) => {
              const matches = (name: string, table?: string) => !q || name.toLowerCase().includes(q) || `${schema.name}.${name}`.toLowerCase().includes(q) || Boolean(table && table.toLowerCase().includes(q))
              const tables = schema.tables.filter((table) => matches(table.name))
              const objects = schema.objects.filter((object) => matches(object.name, object.table))
              const sections = SECTIONS.map((section) => ({
                ...section,
                tables: section.relations ? tables.filter((table) => section.relations!.includes(table.kind)) : [],
                objects: section.object ? objects.filter((object) => object.kind === section.object) : [],
              })).filter((section) => section.tables.length + section.objects.length > 0 || (section.id === 'tables' && !q))
              if (q && sections.length === 0) return null
              const open = q || !collapsed.has(schema.name)
              return (
                <div key={schema.name} className="mb-1">
                  <div className="group flex h-6 items-center gap-1 px-1 text-[11px] text-muted hover:text-fg">
                    <button
                      className="flex min-w-0 flex-1 items-center gap-1 text-left"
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
                      <span className="truncate font-mono">{schema.name}</span>
                      <Pill quiet title="Tables, views and other objects">{schema.tables.length + schema.objects.length}</Pill>
                    </button>
                    {writable && (
                      <span className="flex opacity-0 focus-within:opacity-100 group-hover:opacity-100">
                        <button className="icon-btn h-5 w-5" onClick={() => onCreateTable(schema.name)} title={`New table in ${schema.name}`} aria-label={`New table in ${schema.name}`}>
                          <Plus size={11} />
                        </button>
                        {connection?.supportsSchemas && (
                          <button className="icon-btn h-5 w-5" onClick={() => onDropSchema(schema.name)} title={`Drop schema ${schema.name}`} aria-label={`Drop schema ${schema.name}`}>
                            <Trash2 size={10} />
                          </button>
                        )}
                      </span>
                    )}
                  </div>
                  {open &&
                    sections.map((section) => {
                      const key = `${schema.name}::${section.id}`
                      const sectionOpen = q || (section.defaultOpen !== toggled.has(key))
                      const count = section.tables.length + section.objects.length
                      const Icon = section.icon
                      return (
                        <div key={section.id}>
                          <button
                            className="flex h-6 w-full items-center gap-1 pl-3 pr-1 text-left text-[10px] uppercase tracking-wider text-faint hover:text-muted"
                            onClick={() =>
                              setToggled((current) => {
                                const next = new Set(current)
                                if (next.has(key)) next.delete(key)
                                else next.add(key)
                                return next
                              })
                            }
                            aria-expanded={Boolean(sectionOpen)}
                          >
                            {sectionOpen ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                            <Icon size={10} className="shrink-0" />
                            <span className="flex-1 truncate">{section.label}</span>
                            <span className="font-mono normal-case tracking-normal">{count}</span>
                          </button>
                          {sectionOpen && count === 0 && <p className="py-0.5 pl-8 text-[10px] text-ghost">None yet.</p>}
                          {sectionOpen &&
                            section.tables.map((table) => {
                              const active = selected?.schema === schema.name && selected.table === table.name
                              const view = table.kind === 'view' || table.kind === 'materialized view'
                              const TableIcon = table.kind === 'materialized view' ? Layers : view ? Eye : Table2
                              return (
                                <div key={table.name} className={cx('group relative flex h-7 items-center rounded', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}>
                                  {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
                                  <button
                                    onClick={() => onSelect(schema.name, table.name)}
                                    title={`${schema.name}.${table.name} · ${table.kind}${table.sizeBytes !== null ? ` · ${formatBytes(table.sizeBytes)}` : ''}`}
                                    className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-7 pr-1 text-left"
                                  >
                                    <TableIcon size={11} className="shrink-0 text-faint" />
                                    <span className="min-w-0 flex-1 truncate font-mono text-xs">
                                      <Highlight text={table.name} query={q} />
                                    </span>
                                    <Pill quiet title="Estimated rows">~{table.estimatedRows.toLocaleString()}</Pill>
                                  </button>
                                  {writable && (
                                    <button className="icon-btn mr-1 h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => onDropTable(schema.name, table.name)} title={`Drop ${view ? 'view' : 'table'} ${table.name}`} aria-label={`Drop ${table.name}`}>
                                      <Trash2 size={10} />
                                    </button>
                                  )}
                                </div>
                              )
                            })}
                          {sectionOpen &&
                            section.objects.map((object) => {
                              const owner = object.table
                              const title = [`${schema.name}.${object.name}`, object.kind, owner && `on ${owner}`, object.detail].filter(Boolean).join(' · ')
                              const content = (
                                <>
                                  <Icon size={11} className="shrink-0 text-faint" />
                                  <span className="min-w-0 flex-1 truncate font-mono text-xs">
                                    <Highlight text={object.name} query={q} />
                                  </span>
                                  {(owner || object.detail) && <span className="max-w-[45%] shrink-0 truncate font-mono text-[10px] text-ghost">{owner ?? object.detail}</span>}
                                </>
                              )
                              return owner ? (
                                <button
                                  key={`${owner}.${object.name}`}
                                  onClick={() => onSelect(schema.name, owner)}
                                  title={`${title}\nClick to open ${owner}`}
                                  className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded pl-7 pr-2 text-left text-muted hover:bg-raised hover:text-fg"
                                >
                                  {content}
                                </button>
                              ) : (
                                <div key={object.name + (object.detail ?? '')} title={title} className="flex h-7 min-w-0 items-center gap-1.5 rounded pl-7 pr-2 text-muted">
                                  {content}
                                </div>
                              )
                            })}
                        </div>
                      )
                    })}
                </div>
              )
            })}
          </>
        )}
      </div>
    </SidePanel>
  )
}

