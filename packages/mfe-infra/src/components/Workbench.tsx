import { useCallback, useEffect, useRef, useState } from 'react'
import { Copy, Eye, EyeOff, RefreshCw, ScrollText, Search, Terminal, X } from 'lucide-react'
import { copyText, formatDateTime } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, Highlight, Pill, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { SENSITIVE, infraApi, type Inspect } from '../api'

type Tab = 'logs' | 'env'

const LEVEL = /\b(ERROR|FATAL|PANIC|Exception|CRITICAL)\b/i
const WARN = /\b(WARN|WARNING)\b/i

export function Workbench({ name, tab, onTab }: { name: string | null; tab: Tab; onTab: (tab: Tab) => void }) {
  if (!name) {
    return (
      <SidePanel id="infra.Workbench" side="right" defaultWidth={460} className="flex flex-col bg-surface">
        <EmptyState icon={<Terminal size={18} />} title="Select a container">
          Its logs, environment, networks and mounts appear here.
        </EmptyState>
      </SidePanel>
    )
  }
  return (
    <SidePanel id="infra.Workbench" side="right" defaultWidth={460} className="flex flex-col bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{name}</span>
        <div className="flex rounded border border-line p-0.5" role="tablist">
          {(
            [
              ['logs', 'Live logs'],
              ['env', 'Env & network'],
            ] as const
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => onTab(id)} className={cx('h-6 rounded-sm px-2 text-[11px]', tab === id ? 'bg-raised text-fg' : 'text-faint hover:text-fg')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'logs' ? <Logs key={name} name={name} /> : <EnvNetwork key={name} name={name} />}
    </SidePanel>
  )
}

function Logs({ name }: { name: string }) {
  const [lines, setLines] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [tail, setTail] = useState(true)
  const [filter, setFilter] = useState('')
  const [timestamps, setTimestamps] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = await infraApi.logs(name, 500)
      setLines(result.lines)
      setError(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setLoading(false)
    }
  }, [name])

  useEffect(() => void load(), [load])
  // Auto-tail: relee las últimas líneas cada 2 s y mantiene el scroll abajo.
  useEffect(() => {
    if (!tail) return
    const timer = window.setInterval(() => void load(), 2000)
    return () => window.clearInterval(timer)
  }, [tail, load])
  useEffect(() => {
    if (tail && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines, tail])

  const q = filter.trim().toLowerCase()
  const shown = lines.filter((line) => !q || line.toLowerCase().includes(q))
  // Las líneas traen el timestamp RFC3339 de Docker al inicio.
  const strip = (line: string) => (timestamps ? line : line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s/, ''))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1.5 border-b border-line px-3 py-2">
        <div className="relative flex-1">
          <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setFilter('')} placeholder="Filter: ERROR, WARN, Exception…" className="input h-7 pl-7 pr-7 text-[11px]" spellCheck={false} />
          {filter && (
            <button className="icon-btn absolute right-1 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => setFilter('')} aria-label="Clear filter">
              <X size={11} />
            </button>
          )}
        </div>
        <label className={cx('flex items-center gap-1 text-[11px]', tail ? 'text-ok' : 'text-faint')}>
          <input type="checkbox" checked={tail} onChange={(event) => setTail(event.target.checked)} /> Auto-tail
        </label>
        <label className="flex items-center gap-1 text-[11px] text-faint" title="Show Docker timestamps">
          <input type="checkbox" checked={timestamps} onChange={(event) => setTimestamps(event.target.checked)} /> ts
        </label>
        <button className="icon-btn h-7 w-7" onClick={() => void load()} title="Refresh logs" aria-label="Refresh logs">
          <RefreshCw size={12} className={cx(loading && 'animate-spin')} />
        </button>
        <button className="icon-btn h-7 w-7" onClick={() => void copyText(shown.map(strip).join('\n'), `${shown.length} log lines copied`)} title="Copy logs" aria-label="Copy logs">
          <Copy size={12} />
        </button>
      </div>
      {error && (
        <div className="p-3">
          <ErrorBanner>{error}</ErrorBanner>
        </div>
      )}
      <div ref={box} className="min-h-0 flex-1 overflow-auto bg-base px-3 py-2 font-mono text-[11px] leading-[1.45]">
        {shown.length === 0 ? (
          <p className="text-faint">{q ? `No line contains “${filter}”.` : loading ? 'Loading…' : 'No output.'}</p>
        ) : (
          shown.map((line, index) => (
            <div key={index} className={cx('whitespace-pre-wrap break-all', LEVEL.test(line) ? 'text-[#FCA5A5]' : WARN.test(line) ? 'text-warn' : 'text-muted')}>
              <Highlight text={strip(line)} query={q} />
            </div>
          ))
        )}
      </div>
      <div className="border-t border-line px-3 py-1 font-mono text-[10px] text-faint">
        <ScrollText size={10} className="mr-1 inline" />
        {shown.length} of {lines.length} line(s) · last 500 from docker logs
      </div>
    </div>
  )
}

function EnvNetwork({ name }: { name: string }) {
  const [info, setInfo] = useState<Inspect | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [revealed, setRevealed] = useState<Set<string>>(new Set())

  useEffect(() => {
    infraApi
      .inspect(name)
      .then((result) => (setInfo(result), setError(null)))
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [name])

  if (error) return <div className="p-3"><ErrorBanner>{error}</ErrorBanner></div>
  if (!info) return <p className="p-3 text-xs text-faint">Inspecting…</p>

  const q = filter.trim().toLowerCase()
  const env = info.env.filter((item) => !q || item.key.toLowerCase().includes(q) || item.value.toLowerCase().includes(q))

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <section className="space-y-0.5 border-b border-line px-3 py-2.5 font-mono text-[11px]">
        <p className="text-muted">
          <span className="text-faint">image </span>
          {info.image}
        </p>
        <p className="text-muted">
          <span className="text-faint">state </span>
          {info.state}
          {info.state !== 'running' && ` (exit ${info.exitCode})`} · restarts {info.restartCount}
        </p>
        <p className="text-muted">
          <span className="text-faint">started </span>
          {formatDateTime(info.startedAt)}
        </p>
        {info.command && (
          <p className="truncate text-muted" title={info.command}>
            <span className="text-faint">cmd </span>
            {info.command}
          </p>
        )}
        {info.health && (
          <p className="flex items-center gap-1.5">
            <Pill tone={info.health.status === 'healthy' ? 'ok' : info.health.status === 'unhealthy' ? 'danger' : 'warn'}>{info.health.status}</Pill>
            {info.health.failingStreak > 0 && <span className="text-[#FCA5A5]">failing ×{info.health.failingStreak}</span>}
            <span className="truncate text-faint" title={info.health.lastOutput}>{info.health.lastOutput}</span>
          </p>
        )}
      </section>

      <section className="border-b border-line px-3 py-2.5">
        <div className="mb-1.5 label">Networks</div>
        {info.networks.length === 0 ? (
          <p className="text-[11px] text-faint">Not connected to any network.</p>
        ) : (
          <table className="w-full font-mono text-[11px]">
            <thead>
              <tr className="text-left text-[10px] text-ghost">
                <th className="pb-1 font-normal">network</th>
                <th className="pb-1 font-normal">ip</th>
                <th className="pb-1 font-normal">aliases (DNS)</th>
              </tr>
            </thead>
            <tbody>
              {info.networks.map((network) => (
                <tr key={network.name} className="align-top">
                  <td className="py-0.5 pr-2 text-fg">{network.name}</td>
                  <td className="py-0.5 pr-2">
                    {network.ip ? (
                      <button className="text-[#93C5FD] hover:underline" onClick={() => void copyText(network.ip!, 'IP copied')}>{network.ip}</button>
                    ) : (
                      <span className="text-faint">—</span>
                    )}
                  </td>
                  <td className="py-0.5 text-muted">{network.aliases.join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="border-b border-line px-3 py-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="label">Environment ({info.env.length})</span>
          <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter" className="input h-6 w-[140px] text-[11px]" spellCheck={false} />
        </div>
        <div className="space-y-0.5 font-mono text-[11px]">
          {env.map((item) => {
            const sensitive = SENSITIVE.test(item.key)
            const shown = !sensitive || revealed.has(item.key)
            return (
              <div key={item.key} className="group flex min-w-0 items-start gap-2">
                <span className="shrink-0 text-[#93C5FD]">
                  <Highlight text={item.key} query={q} />
                </span>
                <span className={cx('min-w-0 flex-1 break-all', shown ? 'text-fg' : 'tracking-widest text-faint')}>{shown ? <Highlight text={item.value} query={q} /> : '••••••••'}</span>
                {sensitive && (
                  <button
                    className="icon-btn h-5 w-5 shrink-0"
                    onClick={() =>
                      setRevealed((current) => {
                        const next = new Set(current)
                        if (next.has(item.key)) next.delete(item.key)
                        else next.add(item.key)
                        return next
                      })
                    }
                    aria-label={shown ? `Hide ${item.key}` : `Reveal ${item.key}`}
                  >
                    {shown ? <EyeOff size={10} /> : <Eye size={10} />}
                  </button>
                )}
                <button className="icon-btn h-5 w-5 shrink-0 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => void copyText(`${item.key}=${item.value}`, `${item.key} copied`)} aria-label={`Copy ${item.key}`}>
                  <Copy size={10} />
                </button>
              </div>
            )
          })}
        </div>
      </section>

      <section className="px-3 py-2.5">
        <div className="mb-1.5 label">Mounts ({info.mounts.length})</div>
        {info.mounts.map((mount) => (
          <p key={`${mount.source}-${mount.destination}`} className="truncate font-mono text-[11px] text-muted" title={`${mount.source} → ${mount.destination}`}>
            <span className="text-faint">{mount.type} </span>
            {mount.source} → <span className="text-fg">{mount.destination}</span>
            {mount.readOnly && <span className="text-faint"> (ro)</span>}
          </p>
        ))}
        {info.mounts.length === 0 && <p className="text-[11px] text-faint">None.</p>}
      </section>
    </div>
  )
}
