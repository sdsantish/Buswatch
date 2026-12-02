import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Ban, Clock, Container, Globe, Search, X, Zap } from 'lucide-react'
import { getBus, toast } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, Highlight, Pill, StatusDot, cx } from '@buswatch/shared-sdk/ui'
import { TRIGGER_TONE, functionsApi, hostLabel, type FunctionHost, type FunctionSummary, type HostStatus } from '../api'

export function FunctionsPanel({
  host,
  status,
  functions,
  loading,
  error,
  selected,
  onSelect,
  onStarted,
  headerExtra,
}: {
  host: FunctionHost | null
  status?: HostStatus
  functions: FunctionSummary[]
  loading: boolean
  error?: string
  selected: string | null
  onSelect: (name: string) => void
  onStarted: () => void
  headerExtra?: ReactNode
}) {
  const [filter, setFilter] = useState('')
  const [starting, setStarting] = useState(false)

  if (!host) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
        <EmptyState icon={<Zap size={18} />} title="No host selected">
          Register a Function App on the left to list its functions.
        </EmptyState>
      </main>
    )
  }

  const running = status?.status === 'Running'
  const query = filter.trim().toLowerCase()
  const visible = functions.filter(
    (fn) => !query || fn.name.toLowerCase().includes(query) || fn.trigger.toLowerCase().includes(query) || Object.values(fn.details).some((value) => String(value ?? '').toLowerCase().includes(query)),
  )

  const start = async () => {
    if (!host.containerName) return
    setStarting(true)
    try {
      const result = await functionsApi.startContainer(host.containerName)
      toast.success(`${result.name} is ${result.state}`, { description: 'Waiting for the Functions host to answer…' })
      onStarted()
    } catch (failure) {
      toast.error(`Could not start ${host.containerName}`, { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setStarting(false)
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusDot status={status ? (running ? (status.degraded ? 'pending' : 'up') : 'down') : 'pending'} />
            <h2 className="truncate text-sm font-semibold text-fg">{host.name}</h2>
            <span className="font-mono text-[11px] text-faint">{hostLabel(host)}</span>
          </div>
          <p className="mt-0.5 pl-3.5 font-mono text-[10px] text-faint">
            {status
              ? running
                ? status.degraded ?? `${status.state ?? 'Running'} · runtime ${status.version ?? '?'} · ${status.latencyMs} ms`
                : `${status.status} · ${status.error ?? ''}`
              : 'Checking host…'}
          </p>
        </div>
        {headerExtra}
        {running && (
          <div className="relative w-[220px] shrink-0">
            <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
            <input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && setFilter('')}
              placeholder="Filter functions, queues, routes"
              className="input pl-7 pr-7"
              spellCheck={false}
            />
            {filter && (
              <button className="icon-btn absolute right-1.5 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => setFilter('')} aria-label="Clear filter">
                <X size={12} />
              </button>
            )}
          </div>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {status && !running ? (
          <div className="mx-auto mt-10 w-[460px] space-y-3">
            <EmptyState icon={<Zap size={18} />} title={`${host.name} is ${status.status.toLowerCase()}`}>
              Buswatch asked <span className="font-mono text-muted">{hostLabel(host)}/admin/host/status</span>.
            </EmptyState>
            <ErrorBanner>{status.hint ? `${status.error} — ${status.hint}` : status.error}</ErrorBanner>
            {host.containerName && (
              <div className="flex justify-center">
                <button className="btn btn-primary" onClick={() => void start()} disabled={starting}>
                  <Container size={12} className={cx(starting && 'animate-pulse')} /> {starting ? 'Starting…' : `Start ${host.containerName}`}
                </button>
              </div>
            )}
          </div>
        ) : error ? (
          <ErrorBanner>{error}</ErrorBanner>
        ) : loading || !status ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2">
            {[0, 1, 2].map((key) => <div key={key} className="h-[92px] animate-pulse rounded-md border border-line bg-surface" />)}
          </div>
        ) : functions.length === 0 ? (
          <EmptyState icon={<Zap size={18} />} title="The host has no functions">
            /admin/functions returned an empty list.
          </EmptyState>
        ) : visible.length === 0 ? (
          <p className="text-xs text-faint">Nothing matches “{filter}”.</p>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2">
            {visible.map((fn) => (
              <TriggerCard key={fn.name} fn={fn} query={query} active={fn.name === selected} onSelect={() => onSelect(fn.name)} />
            ))}
          </div>
        )}
      </div>
    </main>
  )
}

function TriggerCard({ fn, query, active, onSelect }: { fn: FunctionSummary; query: string; active: boolean; onSelect: () => void }) {
  const { details } = fn
  const bus = getBus()
  // Solo los triggers de Service Bus enlazan al explorador (queueName también existe en las colas de Storage).
  const sb = fn.trigger === 'ServiceBus'
  const openServiceBus = sb && details.queueName
    ? () => bus.emit('shell:navigate', { module: 'service-bus', params: { queue: details.queueName! } })
    : sb && details.topicName && details.subscriptionName
      ? () => bus.emit('shell:navigate', { module: 'service-bus', params: { topic: details.topicName!, subscription: details.subscriptionName! } })
      : null
  // Las rutas de blob llevan patrones ({name}); se abre el contenedor y el prefijo fijo anterior al primer patrón.
  const blobPrefix = details.path?.split('{')[0].split('/').slice(1).join('/')
  const openStorage =
    fn.trigger === 'Blob' && details.container && !details.container.includes('{')
      ? () => bus.emit('shell:navigate', { module: 'storage', params: { container: details.container!, prefix: blobPrefix ?? '' } })
      : null

  const lines: Array<[string, string]> = []
  if (details.schedule) lines.push(['cron', details.schedule])
  if (details.queueName) lines.push(['queue', details.queueName])
  if (details.topicName) lines.push(['topic', `${details.topicName}${details.subscriptionName ? ` / ${details.subscriptionName}` : ''}`])
  if (details.path) lines.push(['path', details.path])
  if (details.route) lines.push(['route', `${details.methods?.join(',') ?? ''} ${details.route}`.trim()])
  if (details.connection) lines.push(['conn', details.connection])

  return (
    <div
      className={cx(
        'flex flex-col rounded-md border bg-surface transition-colors duration-100',
        active ? 'border-act-line ring-1 ring-act-line' : 'border-line hover:border-[rgba(255,255,255,0.16)]',
      )}
    >
      <button onClick={onSelect} aria-pressed={active} className="flex min-w-0 flex-col gap-1 p-3 text-left">
        <span className="flex w-full min-w-0 items-center gap-2">
          {fn.trigger === 'Timer' ? <Clock size={13} className="shrink-0 text-warn" /> : fn.trigger === 'HTTP' ? <Globe size={13} className="shrink-0 text-ok" /> : <Zap size={13} className="shrink-0 text-[#93C5FD]" />}
          <span className="truncate font-mono text-xs font-medium text-fg" title={fn.name}>
            <Highlight text={fn.name} query={query} />
          </span>
          <span className="ml-auto flex shrink-0 gap-1">
            {fn.isDisabled && (
              <Pill tone="danger" title="Disabled in host configuration">
                <Ban size={9} /> disabled
              </Pill>
            )}
            <Pill tone={TRIGGER_TONE[fn.trigger]} title={fn.triggerType}>{fn.trigger}</Pill>
          </span>
        </span>
        {lines.map(([key, value]) => (
          <span key={key} className="flex w-full min-w-0 gap-2 font-mono text-[10px]">
            <span className="w-10 shrink-0 text-ghost">{key}</span>
            <span className="truncate text-muted" title={value}>
              <Highlight text={value} query={query} />
            </span>
          </span>
        ))}
      </button>
      {(openServiceBus || openStorage) && (
        <div className="flex gap-1.5 px-3 pb-2.5">
          {openServiceBus && (
            <button className="btn btn-ghost h-6 px-1.5 text-[11px]" onClick={openServiceBus}>
              Open in Service Bus <ArrowUpRight size={11} />
            </button>
          )}
          {openStorage && (
            <button className="btn btn-ghost h-6 px-1.5 text-[11px]" onClick={openStorage}>
              Open in Storage <ArrowUpRight size={11} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
