import { useState } from 'react'
import { Container as ContainerIcon, ExternalLink, Play, RefreshCw, RotateCcw, Search, Square, Timer, X } from 'lucide-react'
import { copyText, formatBytes, toast } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, Highlight, cx } from '@buswatch/shared-sdk/ui'
import { infraApi, isRunning, tone, type Container, type Stats } from '../api'

function Bar({ value, label, title }: { value: number; label: string; title: string }) {
  const width = Math.max(0, Math.min(100, value))
  return (
    <div className="w-[92px] shrink-0" title={title}>
      <div className="mb-0.5 font-mono text-[10px] text-muted">{label}</div>
      <div className="h-1 overflow-hidden rounded-full bg-raised">
        <div className={cx('h-full rounded-full', width > 85 ? 'bg-danger' : width > 60 ? 'bg-warn' : 'bg-ok')} style={{ width: `${width}%` }} />
      </div>
    </div>
  )
}

const DOT: Record<ReturnType<typeof tone>, string> = {
  up: 'bg-ok shadow-[0_0_6px_rgba(16,185,129,0.7)] animate-pulse',
  down: 'bg-danger',
  warn: 'bg-warn',
  idle: 'bg-ghost',
}

export function ContainersPanel({
  containers,
  stats,
  error,
  loading,
  query,
  onQuery,
  autoRefresh,
  onAutoRefresh,
  onRefresh,
  selected,
  onSelect,
  onChanged,
}: {
  containers: Container[]
  stats: Map<string, Stats>
  error?: string
  loading: boolean
  query: string
  onQuery: (value: string) => void
  autoRefresh: boolean
  onAutoRefresh: (value: boolean) => void
  onRefresh: () => void
  selected: string | null
  onSelect: (name: string) => void
  onChanged: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const q = query.trim().toLowerCase()

  const act = async (container: Container, action: 'start' | 'stop' | 'restart') => {
    setBusy(container.id)
    try {
      const result = await infraApi.action(container.name, action)
      toast.success(`${container.name} ${action === 'stop' ? 'stopped' : action === 'start' ? 'started' : 'restarted'}`, { description: `state: ${result.state}` })
      onChanged()
    } catch (failure) {
      toast.error(`Could not ${action} ${container.name}`, { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="relative flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={query} onChange={(event) => onQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && onQuery('')} placeholder="Name, image or port (5432)" className="input pl-7 pr-7" spellCheck={false} />
          {query && (
            <button className="icon-btn absolute right-1.5 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => onQuery('')} aria-label="Clear search">
              <X size={12} />
            </button>
          )}
        </div>
        <label className={cx('flex items-center gap-1.5 text-[11px]', autoRefresh ? 'text-ok' : 'text-faint')} title="Refresh containers and stats every 5 s">
          <input type="checkbox" checked={autoRefresh} onChange={(event) => onAutoRefresh(event.target.checked)} />
          <Timer size={12} /> Auto 5s
        </label>
        <button className="btn" onClick={onRefresh}>
          <RefreshCw size={12} className={cx(loading && 'animate-spin')} /> Refresh
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {error ? (
          <div className="p-3">
            <ErrorBanner>{error}</ErrorBanner>
          </div>
        ) : containers.length === 0 ? (
          <EmptyState icon={<ContainerIcon size={18} />} title={q ? `Nothing matches “${query}”` : loading ? 'Loading containers…' : 'No containers'} />
        ) : (
          containers.map((container) => {
            const usage = stats.get(container.id)
            const running = isRunning(container)
            const active = selected === container.name
            return (
              <div key={container.id} className={cx('group flex min-h-[52px] items-center gap-3 border-b border-[rgba(255,255,255,0.04)] pr-3', active ? 'bg-act-soft' : 'hover:bg-raised')}>
                <button onClick={() => onSelect(container.name)} aria-pressed={active} className="flex min-w-0 flex-1 items-center gap-3 py-1.5 pl-3 text-left">
                  <span className={cx('h-2 w-2 shrink-0 rounded-full', DOT[tone(container)])} title={container.health ? `${container.state} · ${container.health}` : container.state} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs text-fg">
                      <Highlight text={container.name} query={q} />
                    </span>
                    <span className="block truncate text-[11px] text-faint" title={container.image}>
                      <Highlight text={container.image} query={q} /> · {container.status}
                    </span>
                  </span>
                </button>
                <span className="flex max-w-[180px] flex-wrap justify-end gap-1">
                  {container.ports
                    .filter((port) => port.publicPort)
                    .map((port) => {
                      const url = `http://localhost:${port.publicPort}`
                      return (
                        <button
                          key={`${port.publicPort}-${port.privatePort}-${port.type}`}
                          className="inline-flex items-center gap-1 rounded border border-line px-1 font-mono text-[10px] text-muted hover:border-act-line hover:text-fg"
                          onClick={(event) => {
                            if (event.altKey) return void copyText(url, 'URL copied')
                            window.open(url, '_blank', 'noopener')
                          }}
                          title={`Open ${url} (Alt+click copies)`}
                        >
                          <Highlight text={`${port.publicPort}:${port.privatePort}`} query={q} />
                          <ExternalLink size={9} />
                        </button>
                      )
                    })}
                </span>
                {running && usage ? (
                  <>
                    <Bar value={usage.cpuPercent} label={`CPU ${usage.cpuPercent.toFixed(1)}%`} title="CPU (100% = one core)" />
                    <Bar value={usage.memoryPercent} label={formatBytes(usage.memoryBytes)} title={`${usage.memoryPercent}% of ${formatBytes(usage.memoryLimitBytes)}`} />
                  </>
                ) : (
                  <span className="w-[192px] shrink-0" />
                )}
                <span className="flex w-[52px] shrink-0 justify-end gap-0.5 opacity-0 focus-within:opacity-100 group-hover:opacity-100">
                  {running ? (
                    <>
                      <button className="icon-btn h-6 w-6" onClick={() => void act(container, 'restart')} disabled={busy === container.id} title="Restart" aria-label={`Restart ${container.name}`}>
                        <RotateCcw size={12} />
                      </button>
                      <button className="icon-btn h-6 w-6" onClick={() => void act(container, 'stop')} disabled={busy === container.id} title="Stop" aria-label={`Stop ${container.name}`}>
                        <Square size={12} />
                      </button>
                    </>
                  ) : (
                    <button className="icon-btn h-6 w-6" onClick={() => void act(container, 'start')} disabled={busy === container.id} title="Start" aria-label={`Start ${container.name}`}>
                      <Play size={12} />
                    </button>
                  )}
                </span>
              </div>
            )
          })
        )}
      </div>
    </main>
  )
}
