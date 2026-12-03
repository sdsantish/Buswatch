import { useMemo, useState } from 'react'
import { Download, Eraser, Eye, Inbox, KeyRound, Pause, Play, RefreshCw, Search, Skull, TriangleAlert, Waypoints, X } from 'lucide-react'
import { previewBody, type EntityStats, type Message, type PeekResult, type ReadMode, type SubQueue, type Subscription, type Target } from '../services/serviceBusClient'
import { formatDateTime, formatRelative, formatTimeMs } from '@buswatch/shared-sdk'
import { useNow } from '@buswatch/shared-sdk'
import { cx, EmptyState, ErrorBanner, Pill } from '@buswatch/shared-sdk/ui'

export function Inspector({
  target,
  subscription,
  stats,
  subQueue,
  onSubQueueChange,
  result,
  error,
  loading,
  live,
  onLiveChange,
  connected,
  onRefresh,
  windowSize,
  onWindowSizeChange,
  arrivals,
  selectedSeq,
  onSelectMessage,
  onPurge,
  filter,
  onFilterChange,
  tracedId,
  pollMs,
  readMode,
  onReadModeChange,
  onReceive,
  receiving,
  received,
}: {
  target: Target
  subscription?: Subscription
  stats?: EntityStats
  subQueue: SubQueue
  onSubQueueChange: (subQueue: SubQueue) => void
  result?: PeekResult
  error?: string
  loading: boolean
  live: boolean
  onLiveChange: (live: boolean) => void
  connected: boolean
  onRefresh: () => void
  windowSize: number
  onWindowSizeChange: (size: number) => void
  arrivals: { perMinute: number; total: number; fresh: Set<string>; tracking: boolean }
  selectedSeq?: string
  onSelectMessage: (message: Message) => void
  onPurge: () => void
  filter: string
  onFilterChange: (filter: string) => void
  /** CorrelationId del rastreo global aplicado como filtro, si lo hay. */
  tracedId?: string
  /** Intervalo real del live tail (configuración en caliente del backend). */
  pollMs: number
  readMode: ReadMode
  onReadModeChange: (mode: ReadMode) => void
  onReceive: (count: number) => void
  receiving: boolean
  /** Último lote consumido en modo Receive & Delete. */
  received: { at: string; messages: Message[] } | null
}) {
  const [receiveCount, setReceiveCount] = useState(10)
  const pollSeconds = Math.round(pollMs / 100) / 10
  const receiveMode = readMode === 'receive'
  const setFilter = onFilterChange
  const now = useNow(1000)
  const messages = useMemo(() => (receiveMode ? received?.messages ?? [] : result?.messages ?? []), [receiveMode, received, result])

  const filtered = useMemo(() => {
    const query = filter.trim().toLowerCase()
    if (!query) return messages
    return messages.filter((message) =>
      [message.messageId, message.correlationId, message.subject, message.sessionId, previewBody(message.body)]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    )
  }, [messages, filter])

  // Con el tab actual, el total del peek es más fresco que /stats (que se refresca cada 10 s).
  const activeCount = subQueue === 'active' && result ? result.total : stats?.active
  const dlqCount = subQueue === 'deadLetter' && result ? result.total : stats?.deadLetter
  const activeCapped = subQueue === 'active' && result ? result.capped : stats?.activeCapped
  const dlqCapped = subQueue === 'deadLetter' && result ? result.capped : stats?.deadLetterCapped
  const lastEnqueued = messages[0]?.enqueuedTimeUtc
  const title = target.subscriptionName ?? target.entityName
  const isDlq = subQueue === 'deadLetter'

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-base">
      <header className="border-b border-line px-5 pb-0 pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-faint">
              <span className="truncate" title={target.entityName}>{target.entityName}</span>
              {target.subscriptionName && <span className="text-ghost">/</span>}
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <h1 className="truncate font-mono text-lg font-medium text-fg" title={title}>{title}</h1>
              {subscription?.requiresSession && (
                <Pill tone="act" title="Session-enabled subscription: active messages are read per session">
                  <KeyRound size={10} /> sessions
                </Pill>
              )}
              {subscription?.maxDeliveryCount !== undefined && (
                <Pill title="MaxDeliveryCount from config.json">max delivery {subscription.maxDeliveryCount}</Pill>
              )}
            </div>
          </div>
          <LiveIndicator live={live && !receiveMode} connected={connected} fetchedAt={receiveMode ? received?.at : result?.fetchedAt} now={now} pollSeconds={pollSeconds} />
        </div>

        <div className="mt-4 grid grid-cols-4 gap-2">
          <Kpi label="Active messages" value={formatCount(activeCount, activeCapped)} tone={activeCount ? 'ok' : undefined} hint="Counted by peeking the subscription (no consumption)" />
          <Kpi label="Dead-letter" value={formatCount(dlqCount, dlqCapped)} tone={dlqCount ? 'warn' : undefined} hint="Messages in the $DeadLetterQueue subqueue" />
          <Kpi
            label="Arrivals / min"
            value={live && arrivals.tracking ? String(arrivals.perMinute) : '—'}
            sub={live ? `${arrivals.total} new this session` : 'paused'}
            hint="Calculated in the browser from new sequence numbers between polls (last 60 s)"
          />
          <Kpi
            label="Last enqueued"
            value={formatRelative(lastEnqueued, now)}
            sub={lastEnqueued ? formatTimeMs(lastEnqueued) : `no messages in ${isDlq ? 'DLQ' : 'queue'}`}
            hint={lastEnqueued ? formatDateTime(lastEnqueued) : undefined}
          />
        </div>

        <div className="mt-3 flex items-end justify-between">
          <div className="flex gap-4" role="tablist">
            <Tab active={!isDlq} onClick={() => onSubQueueChange('active')} icon={<Inbox size={13} />} label="Active" count={formatCount(activeCount, activeCapped)} />
            <Tab active={isDlq} onClick={() => onSubQueueChange('deadLetter')} icon={<Skull size={13} />} label="Dead-letter" count={formatCount(dlqCount, dlqCapped)} warn={!!dlqCount} />
          </div>
        </div>
      </header>

      <div className="flex items-center gap-2 border-b border-line px-5 py-2">
        <div className="relative min-w-[180px] max-w-[320px] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setFilter('')}
            placeholder="MessageId, CorrelationId, SessionId or payload"
            className="input pl-7 pr-7"
            spellCheck={false}
          />
          {filter && (
            <button className="icon-btn absolute right-0.5 top-1/2 h-6 w-6 -translate-y-1/2" onClick={() => setFilter('')} aria-label="Clear filter">
              <X size={12} />
            </button>
          )}
        </div>
        <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-faint">
          {filter ? `${filtered.length} of ${messages.length}` : `${messages.length} loaded`}
        </span>
        {tracedId && filter === tracedId && (
          <Pill tone="act" title="Filter set by the global trace (header correlation input)">
            <Waypoints size={10} /> traced
          </Pill>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <div className="flex rounded border border-line bg-base p-0.5" role="radiogroup" aria-label="Read mode">
            {([
              ['peek', 'Peek', 'Read without removing (peek-lock browse)', <Eye key="i" size={12} />],
              ['receive', 'Receive', 'Receive & Delete: received messages are removed from the subqueue', <Download key="i" size={12} />],
            ] as const).map(([mode, label, hint, icon]) => (
              <button
                key={mode}
                role="radio"
                aria-checked={readMode === mode}
                title={hint}
                onClick={() => onReadModeChange(mode)}
                className={cx(
                  'flex h-6 items-center gap-1 whitespace-nowrap rounded-sm px-2 text-[11px] transition-colors',
                  readMode === mode ? (mode === 'receive' ? 'bg-warn-soft text-warn' : 'bg-raised text-fg') : 'text-faint hover:text-muted',
                )}
              >
                {icon}
                {label}
              </button>
            ))}
          </div>
          {receiveMode ? (
            <>
              <select value={receiveCount} onChange={(event) => setReceiveCount(Number(event.target.value))} className="input h-7 w-[60px] cursor-pointer px-1.5" aria-label="Messages to receive">
                {[1, 10, 50, 100].map((count) => (
                  <option key={count} value={count}>{count}</option>
                ))}
              </select>
              <button className="btn border-warn-line bg-warn-soft text-warn hover:border-warn hover:bg-warn-soft" onClick={() => onReceive(receiveCount)} disabled={receiving}>
                <Download size={12} /> {receiving ? 'Receiving…' : `Receive & delete ${receiveCount}`}
              </button>
            </>
          ) : (
          <>
          <label className="flex items-center gap-1.5 text-xs text-faint" title="Newest messages shown; counts still cover the whole subqueue">
            Show
            <select
              value={windowSize}
              onChange={(event) => onWindowSizeChange(Number(event.target.value))}
              className="input h-7 w-[64px] cursor-pointer px-1.5"
            >
              {[50, 100, 250].map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
          </label>
          <button
            className={cx('btn', live && 'border-ok-line bg-ok-soft text-ok hover:border-ok hover:bg-ok-soft')}
            onClick={() => onLiveChange(!live)}
            title={live ? `Server pushes changes, checking every ${pollSeconds} s — click to pause` : 'Paused — click to resume'}
          >
            {live ? <Pause size={12} /> : <Play size={12} />}
            {live ? 'Live tail' : 'Paused'}
          </button>
          <button className="icon-btn border border-line" onClick={onRefresh} disabled={loading} title="Refresh now" aria-label="Refresh now">
            <RefreshCw size={13} className={cx(loading && 'animate-spin')} />
          </button>
          </>
          )}
          <button className="btn btn-danger" onClick={onPurge} title={`Delete every message in the ${isDlq ? 'dead-letter' : 'active'} subqueue`}>
            <Eraser size={12} /> Purge
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {receiveMode && (
          <div className="flex items-start gap-2 border-b border-warn-line bg-warn-soft px-5 py-2 text-[11px] leading-4 text-warn">
            <TriangleAlert size={12} className="mt-0.5 shrink-0" />
            <span>
              {received
                ? `${received.messages.length} message${received.messages.length === 1 ? '' : 's'} received and deleted at ${formatTimeMs(received.at)}. They no longer exist in the ${isDlq ? 'dead-letter' : 'active'} subqueue; open one to replay it.`
                : `Receive & Delete consumes the oldest messages of the ${isDlq ? 'dead-letter' : 'active'} subqueue. Live tail is paused in this mode.`}
            </span>
          </div>
        )}
        {!receiveMode && error && <div className="p-4"><ErrorBanner>{error}</ErrorBanner></div>}
        {receiveMode && messages.length === 0 ? (
          <EmptyState icon={<Download size={18} />} title={received ? 'Nothing was waiting' : 'Nothing received yet'}>
            {received ? 'The subqueue was empty when you received.' : 'Choose how many messages to consume and press Receive & delete.'}
          </EmptyState>
        ) : !error && loading && !result && !receiveMode ? (
          <ListSkeleton />
        ) : messages.length === 0 ? (
          <EmptyState icon={isDlq ? <Skull size={18} /> : <Inbox size={18} />} title={isDlq ? 'Dead-letter queue is empty' : 'No active messages'}>
            {isDlq
              ? 'Messages that exceed MaxDeliveryCount, expire, or are rejected by the emulator land here.'
              : live
                ? `Watching for new messages every ${pollSeconds} s. Publish one from the composer to test the flow.`
                : 'Live tail is paused. Refresh or resume to look for new messages.'}
          </EmptyState>
        ) : filtered.length === 0 ? (
          <EmptyState icon={<Search size={18} />} title="No loaded message matches the filter">
            The filter only covers the {messages.length} newest messages loaded.
          </EmptyState>
        ) : (
          <MessageTable messages={filtered} dlq={isDlq} fresh={arrivals.fresh} selectedSeq={selectedSeq} onSelect={onSelectMessage} maxDelivery={subscription?.maxDeliveryCount} />
        )}
      </div>
    </section>
  )
}

function formatCount(value: number | null | undefined, capped?: boolean) {
  if (value === null || value === undefined) return '—'
  return `${value}${capped ? '+' : ''}`
}

function Kpi({ label, value, sub, tone, hint }: { label: string; value: string; sub?: string; tone?: 'ok' | 'warn'; hint?: string }) {
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2" title={hint}>
      <div className="label">{label}</div>
      <div className={cx('mt-1 font-mono text-lg font-medium tabular-nums leading-6', tone === 'ok' && 'text-ok', tone === 'warn' && 'text-warn', !tone && 'text-fg')}>
        {value}
      </div>
      <div className="truncate font-mono text-[10px] text-faint">{sub ?? ' '}</div>
    </div>
  )
}

function Tab({ active, onClick, icon, label, count, warn }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string; count: string; warn?: boolean }) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cx(
        'relative flex h-9 items-center gap-1.5 text-xs font-medium transition-colors duration-100',
        active ? 'text-fg' : 'text-faint hover:text-muted',
      )}
    >
      {icon}
      {label}
      <Pill tone={warn ? 'warn' : 'neutral'}>{count}</Pill>
      {active && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-act" />}
    </button>
  )
}

function LiveIndicator({ live, connected, fetchedAt, now, pollSeconds }: { live: boolean; connected: boolean; fetchedAt?: string; now: number; pollSeconds: number }) {
  const status = !connected ? 'Reconnecting…' : live ? `Live · ${pollSeconds} s` : 'Paused'
  return (
    <div className="flex shrink-0 items-center gap-2 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] text-faint">
      <span className={cx('h-1.5 w-1.5 rounded-full', !connected ? 'bg-danger' : live ? 'animate-pulse bg-ok' : 'bg-faint')} />
      <span className={cx(live && connected && 'text-ok')}>{status}</span>
      {fetchedAt && <span className="font-mono text-ghost">· {formatRelative(fetchedAt, now)}</span>}
    </div>
  )
}

const columns = 'grid grid-cols-[104px_56px_minmax(150px,1.1fr)_minmax(90px,0.6fr)_44px_minmax(160px,2fr)] items-center gap-3'

function MessageTable({
  messages,
  dlq,
  fresh,
  selectedSeq,
  onSelect,
  maxDelivery,
}: {
  messages: Message[]
  dlq: boolean
  fresh: Set<string>
  selectedSeq?: string
  onSelect: (message: Message) => void
  maxDelivery?: number
}) {
  return (
    <div role="grid" aria-label="Messages" className="text-xs">
      <div role="row" className={cx(columns, 'sticky top-0 z-10 h-8 border-b border-line bg-base/95 px-5 backdrop-blur')}>
        {['Enqueued', 'Seq', 'MessageId', dlq ? 'DLQ reason' : 'Subject', 'Dlv', 'Payload'].map((header) => (
          <span key={header} role="columnheader" className="label truncate">{header}</span>
        ))}
      </div>
      {messages.map((message) => {
        const selected = message.sequenceNumber === selectedSeq
        const delivery = message.deliveryCount ?? 0
        const nearLimit = maxDelivery !== undefined && delivery >= maxDelivery - 1
        return (
          <div
            key={`${message.sequenceNumber}-${message.messageId}`}
            role="row"
            tabIndex={0}
            aria-selected={selected}
            onClick={() => onSelect(message)}
            onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && (event.preventDefault(), onSelect(message))}
            className={cx(
              columns,
              'relative h-9 cursor-pointer border-b border-white/[0.05] px-5 outline-none transition-colors duration-100',
              selected ? 'bg-act-soft' : 'hover:bg-surface focus-visible:bg-surface',
              message.sequenceNumber && fresh.has(message.sequenceNumber) && !selected && 'animate-arrive',
            )}
          >
            {selected && <span className="absolute inset-y-0 left-0 w-0.5 bg-act" />}
            <span className="font-mono text-[11px] tabular-nums text-muted" title={formatDateTime(message.enqueuedTimeUtc)}>
              {formatTimeMs(message.enqueuedTimeUtc)}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-faint">#{message.sequenceNumber ?? '?'}</span>
            <span className="truncate font-mono text-[11px] text-fg" title={message.messageId}>{message.messageId}</span>
            <span className={cx('truncate', dlq ? 'text-warn' : 'text-muted')} title={dlq ? message.deadLetterErrorDescription ?? message.deadLetterReason : message.subject}>
              {dlq ? message.deadLetterReason ?? '—' : message.subject ?? <span className="text-ghost">—</span>}
            </span>
            <span
              className={cx('font-mono text-[11px] tabular-nums', delivery > 1 ? (nearLimit ? 'text-warn' : 'text-muted') : 'text-ghost')}
              title={maxDelivery !== undefined ? `Delivery count ${delivery} of ${maxDelivery}` : `Delivery count ${delivery}`}
            >
              {delivery}
            </span>
            <span className="truncate font-mono text-[11px] text-faint" title={previewBody(message.body)}>
              {message.sessionId && <span className="mr-1.5 text-[#93C5FD]">[{message.sessionId}]</span>}
              {previewBody(message.body)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="space-y-px pt-8">
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="flex h-9 items-center gap-3 px-5">
          <div className="h-3 w-20 animate-pulse rounded bg-surface" />
          <div className="h-3 w-10 animate-pulse rounded bg-surface" />
          <div className="h-3 w-48 animate-pulse rounded bg-surface" />
          <div className="h-3 flex-1 animate-pulse rounded bg-surface" />
        </div>
      ))}
    </div>
  )
}
