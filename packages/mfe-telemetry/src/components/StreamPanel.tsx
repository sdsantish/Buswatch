import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, ChevronDown, ChevronRight, Eraser, GitBranch, Pause, Play, Search, X } from 'lucide-react'
import { formatTimeMs } from '@buswatch/shared-sdk'
import { EmptyState, Highlight, Pill, cx } from '@buswatch/shared-sdk/ui'
import { ANONYMOUS, KIND_META, formatDuration, groupItems, isFailure, roleOf, type GroupBy, type TelemetryItem } from '../api'

export interface Correlation {
  operationId: string
  hops: number
  services: number
  /** Del primer evento al final del último (time + duración). */
  totalMs: number
  startedAt: string
}

export function StreamPanel({
  items,
  total,
  query,
  onQueryChange,
  live,
  pending,
  onToggleLive,
  onClear,
  correlation,
  onCorrelate,
  onExitCorrelation,
  selectedId,
  onSelect,
  groupBy,
  onGroupByChange,
}: {
  items: TelemetryItem[]
  total: number
  query: string
  onQueryChange: (value: string) => void
  live: boolean
  pending: number
  onToggleLive: () => void
  onClear: () => void
  correlation: Correlation | null
  onCorrelate: (operationId: string) => void
  onExitCorrelation: () => void
  selectedId: string | null
  onSelect: (id: string) => void
  groupBy: GroupBy
  onGroupByChange: (value: GroupBy) => void
}) {
  const searchRef = useRef<HTMLInputElement>(null)
  const start = correlation ? Date.parse(correlation.startedAt) : 0
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  // The correlator already shows a single operation in order: grouping applies to the live stream only.
  const groups = useMemo(() => (groupBy === 'none' || correlation ? null : groupItems(items, groupBy)), [items, groupBy, correlation])
  const toggleGroup = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const renderRow = (item: TelemetryItem) => {
    const meta = KIND_META[item.kind]
    const failed = isFailure(item)
    const active = item.id === selectedId
    const sender = roleOf(item)
    return (
      <div
        key={item.id}
        className={cx(
          'flex h-7 items-center gap-3 border-b border-[rgba(255,255,255,0.03)] pr-3 text-xs',
          active ? 'bg-act-soft' : 'hover:bg-raised',
          failed && !active && 'bg-[rgba(239,68,68,0.04)]',
        )}
      >
        <button onClick={() => onSelect(item.id)} aria-pressed={active} className={cx('flex h-full min-w-0 flex-1 items-center gap-3 text-left', groups ? 'pl-6' : 'pl-3')}>
          <span className="w-[86px] shrink-0 font-mono text-[10px] text-faint" title={item.time}>
            {correlation ? `+${formatDuration(Date.parse(item.time) - start)}` : formatTimeMs(item.time)}
          </span>
          <span className={cx('w-[46px] shrink-0 rounded border px-1 text-center font-mono text-[9px] leading-4', meta.className)}>{meta.badge}</span>
          <span className={cx('w-[120px] shrink-0 truncate font-mono text-[11px]', sender === ANONYMOUS ? 'italic text-faint' : 'text-muted')} title={sender}>
            {sender}
          </span>
          <span className={cx('min-w-0 flex-1 truncate', failed ? 'text-[#FCA5A5]' : 'text-fg')} title={item.summary}>
            <Highlight text={item.summary} query={query} />
          </span>
          <span className="w-[64px] shrink-0 text-right font-mono text-[10px] text-muted">{formatDuration(item.durationMs) ?? ''}</span>
        </button>
        <span className="w-[92px] shrink-0">
          {item.operationId && (
            <button
              className="max-w-full truncate rounded border border-line px-1 font-mono text-[10px] text-faint hover:border-act-line hover:text-[#93C5FD]"
              onClick={() => onCorrelate(item.operationId!)}
              title={`Correlate ${item.operationId}`}
            >
              op: {item.operationId.slice(0, 8)}…
            </button>
          )}
        </span>
      </div>
    )
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="relative flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && (onQueryChange(''), event.currentTarget.blur())}
            placeholder="Message, exception, target, URL or Operation ID"
            className="input pl-7 pr-7"
            spellCheck={false}
          />
          <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
            {query ? (
              <button className="icon-btn h-5 w-5" onClick={() => onQueryChange('')} aria-label="Clear search">
                <X size={12} />
              </button>
            ) : (
              <span className="kbd">/</span>
            )}
          </span>
        </div>
        <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-faint" title={correlation ? 'The trace correlator shows one operation in order' : 'Group the stream'}>
          Group
          <select className="input h-7 w-[112px] py-0 text-xs" value={groupBy} onChange={(event) => onGroupByChange(event.target.value as GroupBy)} disabled={Boolean(correlation)}>
            <option value="none">None</option>
            <option value="service">Service</option>
            <option value="operation">Operation</option>
          </select>
        </label>
        <button className={cx('btn', live ? 'text-ok' : 'text-warn')} onClick={onToggleLive} title={live ? 'Pause the stream (new items are held)' : 'Resume and show held items'}>
          {live ? <Pause size={12} /> : <Play size={12} />}
          {live ? 'Live' : pending > 0 ? `Paused · ${pending} new` : 'Paused'}
        </button>
        <button className="btn" onClick={onClear} disabled={total === 0} title="Empty the receiver buffer for everyone">
          <Eraser size={12} /> Clear
        </button>
      </div>

      {correlation && (
        <div className="flex items-center gap-3 border-b border-act-line bg-act-soft px-3 py-2 text-xs">
          <GitBranch size={13} className="shrink-0 text-[#93C5FD]" />
          <span className="min-w-0 flex-1 truncate">
            <span className="text-muted">Trace correlator · </span>
            <span className="font-mono text-fg" title={correlation.operationId}>{correlation.operationId}</span>
          </span>
          <span className="shrink-0 font-mono text-[11px] text-muted">
            {correlation.hops} items · {correlation.services} service{correlation.services === 1 ? '' : 's'} · {formatDuration(correlation.totalMs)}
          </span>
          <button className="btn btn-ghost h-6 px-2" onClick={onExitCorrelation}>
            <X size={12} /> Exit
          </button>
        </div>
      )}

      <div className="flex h-7 items-center gap-3 border-b border-line px-3 font-mono text-[10px] uppercase tracking-wide text-ghost">
        <span className="w-[86px] shrink-0">{correlation ? '+offset' : 'time'}</span>
        <span className="w-[46px] shrink-0">type</span>
        <span className="w-[120px] shrink-0">service</span>
        <span className="flex-1">summary</span>
        <span className="w-[64px] shrink-0 text-right">duration</span>
        <span className="w-[92px] shrink-0">operation</span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto" aria-label="Telemetry items">
        {items.length === 0 ? (
          <EmptyState icon={<Activity size={18} />} title={total === 0 ? 'Waiting for telemetry' : 'Nothing matches the filters'}>
            {total === 0 ? 'Point an Application Insights SDK at the connection string on the left.' : `${total} item(s) are hidden by the current filters.`}
          </EmptyState>
        ) : groups ? (
          groups.map((group) => {
            const open = !collapsed.has(group.key)
            return (
              <section key={group.key || '(none)'} aria-label={group.label}>
                <div className="sticky top-0 z-[1] flex h-8 items-center gap-2 border-b border-line bg-surface pr-3 text-xs">
                  <button onClick={() => toggleGroup(group.key)} aria-expanded={open} className="flex h-full min-w-0 flex-1 items-center gap-2 pl-2 text-left hover:bg-raised">
                    {open ? <ChevronDown size={13} className="shrink-0 text-faint" /> : <ChevronRight size={13} className="shrink-0 text-faint" />}
                    <span className={cx('min-w-0 truncate font-mono', group.key === ANONYMOUS && groupBy === 'service' ? 'italic text-muted' : 'text-fg')} title={group.label}>
                      {group.label}
                    </span>
                    {groupBy === 'operation' && (
                      <span className="min-w-0 truncate font-mono text-[10px] text-faint" title={group.services.join(', ')}>
                        {group.services.join(' → ')}
                      </span>
                    )}
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                      {group.failures > 0 && <Pill tone="danger">{group.failures} failed</Pill>}
                      <Pill>{group.items.length}</Pill>
                      <span className="w-[78px] text-right font-mono text-[10px] text-faint">{formatTimeMs(new Date(group.lastAt).toISOString())}</span>
                    </span>
                  </button>
                  {group.operationId && (
                    <button
                      className="shrink-0 rounded border border-line px-1 font-mono text-[10px] text-faint hover:border-act-line hover:text-[#93C5FD]"
                      onClick={() => onCorrelate(group.operationId!)}
                      title={`Correlate ${group.operationId}`}
                    >
                      op: {group.operationId.slice(0, 8)}…
                    </button>
                  )}
                </div>
                {open && group.items.map(renderRow)}
              </section>
            )
          })
        ) : (
          items.map(renderRow)
        )}
      </div>
    </main>
  )
}
