import { Eraser, Network, Search, Ticket, X } from 'lucide-react'
import { formatTimeMs } from '@buswatch/shared-sdk'
import { EmptyState, Highlight, Pill, cx } from '@buswatch/shared-sdk/ui'
import { POLICY_LABEL, type TokenEntry, type TrafficEntry } from '../api'

export type LogTab = 'traffic' | 'tokens'

function statusTone(status: number) {
  if (status === 0 || status >= 500) return 'danger' as const
  if (status >= 400) return 'warn' as const
  return 'ok' as const
}

export function LogsPanel({
  tab,
  onTab,
  traffic,
  tokens,
  query,
  onQuery,
  onClear,
  selectedId,
  onSelectTraffic,
  onSelectToken,
}: {
  tab: LogTab
  onTab: (tab: LogTab) => void
  traffic: TrafficEntry[]
  tokens: TokenEntry[]
  query: string
  onQuery: (value: string) => void
  onClear: () => void
  selectedId: string | null
  onSelectTraffic: (entry: TrafficEntry) => void
  onSelectToken: (entry: TokenEntry) => void
}) {
  const q = query.trim().toLowerCase()
  const trafficRows = traffic
    .filter((entry) => !q || [entry.path, entry.method, String(entry.status), POLICY_LABEL[entry.policy], entry.apiName, entry.targetUrl, entry.consumer, entry.correlationId].some((value) => value?.toLowerCase().includes(q)))
    .slice()
    .reverse()
  const tokenRows = tokens
    .filter((entry) => !q || [entry.clientId, entry.appName, entry.scope, entry.audience, String(entry.status), entry.error, entry.source].some((value) => value?.toLowerCase().includes(q)))
    .slice()
    .reverse()
  const failures = { traffic: traffic.filter((entry) => entry.status >= 400 || entry.status === 0).length, tokens: tokens.filter((entry) => entry.status >= 400).length }

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="flex rounded border border-line p-0.5" role="tablist">
          {(['traffic', 'tokens'] as const).map((item) => (
            <button
              key={item}
              role="tab"
              aria-selected={tab === item}
              className={cx('flex h-6 items-center gap-1.5 rounded-sm px-2 text-xs', tab === item ? 'bg-raised text-fg' : 'text-faint hover:text-fg')}
              onClick={() => onTab(item)}
            >
              {item === 'traffic' ? <Network size={12} /> : <Ticket size={12} />}
              {item === 'traffic' ? 'APIM traffic' : 'Token log'}
              <Pill tone={failures[item] ? 'danger' : 'neutral'}>{item === 'traffic' ? traffic.length : tokens.length}</Pill>
            </button>
          ))}
        </div>
        <div className="relative flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={query} onChange={(event) => onQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && onQuery('')} placeholder={tab === 'traffic' ? 'Route, status, policy, consumer, correlation id' : 'Client, scope, audience, status'} className="input pl-7 pr-7" spellCheck={false} />
          {query && (
            <button className="icon-btn absolute right-1.5 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => onQuery('')} aria-label="Clear filter">
              <X size={12} />
            </button>
          )}
        </div>
        <button className="btn" onClick={onClear} disabled={(tab === 'traffic' ? traffic.length : tokens.length) === 0}>
          <Eraser size={12} /> Clear
        </button>
      </div>

      {tab === 'traffic' ? (
        <>
          <div className="flex h-7 items-center gap-3 border-b border-line px-3 font-mono text-[10px] uppercase tracking-wide text-ghost">
            <span className="w-[86px] shrink-0">time</span>
            <span className="w-[52px] shrink-0">method</span>
            <span className="flex-1">route → backend</span>
            <span className="w-[112px] shrink-0">policy</span>
            <span className="w-[40px] shrink-0 text-right">code</span>
            <span className="w-[56px] shrink-0 text-right">latency</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {trafficRows.length === 0 ? (
              <EmptyState icon={<Network size={18} />} title={traffic.length ? 'Nothing matches the filter' : 'No traffic yet'}>
                {traffic.length ? '' : 'Call /apim/{prefix}/… on this API to see each exchange here.'}
              </EmptyState>
            ) : (
              trafficRows.map((entry) => (
                <button
                  key={entry.id}
                  onClick={() => onSelectTraffic(entry)}
                  aria-pressed={selectedId === entry.id}
                  className={cx('flex h-7 w-full items-center gap-3 border-b border-[rgba(255,255,255,0.03)] px-3 text-left text-xs', selectedId === entry.id ? 'bg-act-soft' : 'hover:bg-raised')}
                >
                  <span className="w-[86px] shrink-0 font-mono text-[10px] text-faint">{formatTimeMs(entry.at)}</span>
                  <span className="w-[52px] shrink-0 font-mono text-[11px] text-muted">{entry.method}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg" title={`${entry.path}${entry.targetUrl ? ` → ${entry.targetUrl}` : ''}`}>
                    <Highlight text={entry.path} query={q} />
                    {entry.targetUrl && <span className="text-faint"> → {entry.targetUrl}</span>}
                  </span>
                  <span className="w-[112px] shrink-0" title={entry.policyDetail}>
                    <Pill tone={entry.policy === 'ok' ? 'ok' : entry.policy === 'backend-error' ? 'warn' : 'danger'}>{POLICY_LABEL[entry.policy]}</Pill>
                  </span>
                  <span className="w-[40px] shrink-0 text-right">
                    <Pill tone={statusTone(entry.status)}>{entry.status || 'ERR'}</Pill>
                  </span>
                  <span className="w-[56px] shrink-0 text-right font-mono text-[10px] text-muted">{entry.durationMs} ms</span>
                </button>
              ))
            )}
          </div>
        </>
      ) : (
        <>
          <div className="flex h-7 items-center gap-3 border-b border-line px-3 font-mono text-[10px] uppercase tracking-wide text-ghost">
            <span className="w-[86px] shrink-0">time</span>
            <span className="w-[140px] shrink-0">client</span>
            <span className="flex-1">scope / audience</span>
            <span className="w-[92px] shrink-0">status</span>
            <span className="w-[86px] shrink-0">expires</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {tokenRows.length === 0 ? (
              <EmptyState icon={<Ticket size={18} />} title={tokens.length ? 'Nothing matches the filter' : 'No tokens requested yet'}>
                {tokens.length ? '' : 'Requests to the token endpoint and tokens generated on the right appear here.'}
              </EmptyState>
            ) : (
              tokenRows.map((entry) => (
                <button
                  key={entry.id}
                  onClick={() => onSelectToken(entry)}
                  aria-pressed={selectedId === entry.id}
                  className={cx('flex h-7 w-full items-center gap-3 border-b border-[rgba(255,255,255,0.03)] px-3 text-left text-xs', selectedId === entry.id ? 'bg-act-soft' : 'hover:bg-raised')}
                >
                  <span className="w-[86px] shrink-0 font-mono text-[10px] text-faint">{formatTimeMs(entry.at)}</span>
                  <span className="w-[140px] shrink-0 truncate font-mono text-[11px] text-muted" title={entry.clientId}>
                    {entry.appName ?? entry.clientId ?? '(no client_id)'}
                    {entry.source !== 'endpoint' && <span className="text-ghost"> · {entry.source === 'msi' ? 'managed identity' : entry.source}</span>}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg" title={entry.error ?? entry.scope ?? entry.audience}>
                    {entry.error ? <span className="text-[#FCA5A5]">{entry.error}</span> : (entry.scope ?? entry.audience)}
                  </span>
                  <span className="w-[92px] shrink-0">
                    <Pill tone={entry.status === 200 ? 'ok' : 'danger'}>{entry.status === 200 ? '200 Issued' : `${entry.status} Denied`}</Pill>
                  </span>
                  <span className="w-[86px] shrink-0 font-mono text-[10px] text-faint">{entry.expiresAt ? formatTimeMs(entry.expiresAt) : ''}</span>
                </button>
              ))
            )}
          </div>
        </>
      )}
    </main>
  )
}
