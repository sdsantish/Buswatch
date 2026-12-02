import { Activity, Eraser, Search, X } from 'lucide-react'
import { formatTimeMs } from '@buswatch/shared-sdk'
import { EmptyState, Highlight, Pill, cx } from '@buswatch/shared-sdk/ui'
import { statusTone, type Integration, type TrafficEntry } from '../api'

export type Direction = 'all' | 'inbound' | 'outbound'

export function TrafficPanel({
  entries,
  integrations,
  direction,
  onDirection,
  namespace,
  onNamespace,
  query,
  onQuery,
  onClear,
  selectedId,
  onSelect,
}: {
  entries: TrafficEntry[]
  integrations: Integration[]
  direction: Direction
  onDirection: (value: Direction) => void
  namespace: string
  onNamespace: (value: string) => void
  query: string
  onQuery: (value: string) => void
  onClear: () => void
  selectedId: string | null
  onSelect: (entry: TrafficEntry) => void
}) {
  const q = query.trim().toLowerCase()
  const rows = entries
    .filter((entry) => direction === 'all' || entry.direction === direction)
    .filter((entry) => !namespace || entry.namespace === namespace)
    .filter((entry) => !q || [entry.url, entry.method, String(entry.status), entry.source, entry.error].some((value) => value?.toLowerCase().includes(q)))
    .slice()
    .reverse()

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <div className="flex rounded border border-line p-0.5" role="tablist">
          {(['all', 'inbound', 'outbound'] as const).map((item) => (
            <button key={item} role="tab" aria-selected={direction === item} onClick={() => onDirection(item)} className={cx('h-6 rounded-sm px-2 text-xs capitalize', direction === item ? 'bg-raised text-fg' : 'text-faint hover:text-fg')}>
              {item === 'inbound' ? 'Inbound mocks' : item === 'outbound' ? 'Outbound requests' : 'All'}
            </button>
          ))}
        </div>
        <select className="input h-7 w-[150px] font-mono text-[11px]" value={namespace} onChange={(event) => onNamespace(event.target.value)} aria-label="Namespace filter">
          <option value="">all namespaces</option>
          {integrations.map((integration) => <option key={integration.id} value={integration.namespace}>{integration.namespace}</option>)}
        </select>
        <div className="relative min-w-[160px] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={query} onChange={(event) => onQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && onQuery('')} placeholder="Route, status, scenario" className="input pl-7 pr-7" spellCheck={false} />
          {query && (
            <button className="icon-btn absolute right-1.5 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => onQuery('')} aria-label="Clear search">
              <X size={12} />
            </button>
          )}
        </div>
        <button className="btn" onClick={onClear} disabled={entries.length === 0}>
          <Eraser size={12} /> Clear
        </button>
      </div>
      <div className="flex h-7 items-center gap-3 border-b border-line px-3 font-mono text-[10px] uppercase tracking-wide text-ghost">
        <span className="w-[86px] shrink-0">time</span>
        <span className="w-[68px] shrink-0">direction</span>
        <span className="w-[52px] shrink-0">method</span>
        <span className="flex-1">route</span>
        <span className="w-[40px] shrink-0 text-right">code</span>
        <span className="w-[60px] shrink-0 text-right">time</span>
        <span className="w-[120px] shrink-0">scenario / request</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <EmptyState icon={<Activity size={18} />} title={entries.length ? 'Nothing matches the filters' : 'No traffic yet'}>
            {entries.length ? '' : 'Call a /mock/… URL from a local service or send an HTTP request.'}
          </EmptyState>
        ) : (
          rows.map((entry) => (
            <button
              key={entry.id}
              onClick={() => onSelect(entry)}
              aria-pressed={selectedId === entry.id}
              className={cx('flex h-7 w-full items-center gap-3 border-b border-[rgba(255,255,255,0.03)] px-3 text-left text-xs', selectedId === entry.id ? 'bg-act-soft' : 'hover:bg-raised')}
            >
              <span className="w-[86px] shrink-0 font-mono text-[10px] text-faint">{formatTimeMs(entry.at)}</span>
              <span className="w-[68px] shrink-0">
                <span className={cx('rounded border px-1 font-mono text-[9px] leading-4', entry.direction === 'inbound' ? 'border-act-line bg-act-soft text-[#93C5FD]' : 'border-[rgba(167,139,250,0.35)] bg-[rgba(167,139,250,0.12)] text-[#C4B5FD]')}>
                  {entry.direction === 'inbound' ? 'INBOUND' : 'OUTBOUND'}
                </span>
              </span>
              <span className="w-[52px] shrink-0 font-mono text-[11px] text-muted">{entry.method}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg" title={entry.url}>
                <Highlight text={entry.url} query={q} />
              </span>
              <span className="w-[40px] shrink-0 text-right">
                <Pill tone={statusTone(entry.status)}>{entry.status || 'ERR'}</Pill>
              </span>
              <span className="w-[60px] shrink-0 text-right font-mono text-[10px] text-muted" title={entry.latencyMs !== undefined ? `${entry.latencyMs} ms simulated` : 'measured'}>
                {entry.durationMs} ms
              </span>
              <span className={cx('w-[120px] shrink-0 truncate text-[11px]', entry.error ? 'text-[#FCA5A5]' : 'text-faint')} title={entry.error ?? entry.source}>
                {entry.error ?? entry.source}
              </span>
            </button>
          ))
        )}
      </div>
    </main>
  )
}
