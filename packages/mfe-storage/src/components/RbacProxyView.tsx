import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Download, ShieldCheck, Trash2, X } from 'lucide-react'
import { copyText, getBus, toast, useRealtimeEvent } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, Pill, StatusDot, cx } from '@buswatch/shared-sdk/ui'
import { rbacProxyService, type ProxyEndpoint, type ProxyLogEntry, type RbacProxyStatus } from '../services/azuriteService'

const KEY = ['blob', 'rbac-proxy']

function Endpoint({ label, endpoint }: { label: string; endpoint: ProxyEndpoint }) {
  return (
    <div className="flex items-center gap-2 rounded border border-line bg-surface px-2.5 py-2">
      <StatusDot status={endpoint.listening ? 'up' : 'down'} />
      <span className="w-[42px] text-[11px] text-muted">{label}</span>
      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg" title={endpoint.error ?? endpoint.url}>
        {endpoint.listening ? endpoint.url : endpoint.error ?? 'Not listening'}
      </span>
      <button className="icon-btn h-6 w-6" onClick={() => void copyText(endpoint.url, `${label} account URL copied`)} title="Copy account URL" aria-label={`Copy ${label} account URL`}>
        <Copy size={12} />
      </button>
    </div>
  )
}

/** Requests through the HTTPS RBAC proxy: who called, what it needed and which role allowed it (or why not). */
export function RbacProxyView({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient()
  const [filter, setFilter] = useState<'all' | 'denied'>('all')
  const status = useQuery({ queryKey: KEY, queryFn: rbacProxyService.status, refetchInterval: 30_000 })
  const principals = useQuery({ queryKey: ['blob', 'rbac-principals'], queryFn: rbacProxyService.principals, staleTime: 10_000 })

  useRealtimeEvent('storage:proxy', (event) => {
    const { room: _room, ...entry } = event as ProxyLogEntry & { room?: string }
    queryClient.setQueryData<RbacProxyStatus>(KEY, (current) => (current ? { ...current, log: [entry, ...current.log].slice(0, 300) } : current))
    if (entry.principal && !principals.data?.[entry.principal]) void queryClient.invalidateQueries({ queryKey: ['blob', 'rbac-principals'] })
  })

  const log = useMemo(() => (status.data?.log ?? []).filter((entry) => filter === 'all' || entry.decision === 'denied'), [status.data, filter])
  const denied = status.data?.log.filter((entry) => entry.decision === 'denied').length ?? 0
  const name = (clientId?: string) => (clientId ? principals.data?.[clientId] ?? `${clientId.slice(0, 8)}…` : 'anonymous')

  const clear = async () => {
    try {
      await rbacProxyService.clearLog()
      queryClient.setQueryData<RbacProxyStatus>(KEY, (current) => (current ? { ...current, log: [] } : current))
    } catch (failure) {
      toast.error((failure as Error).message)
    }
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-base">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-4">
        <ShieldCheck size={14} className="text-ok" />
        <span className="text-[13px] font-medium text-fg">RBAC proxy</span>
        <span className="text-[11px] text-faint">Entra token + role assignment, like Azure Storage with Microsoft Entra auth</span>
        <span className="flex-1" />
        <button className="icon-btn h-7 w-7" onClick={onClose} title="Close" aria-label="Close RBAC proxy">
          <X size={14} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <section className="space-y-2 border-b border-line p-4">
          {status.error && <ErrorBanner>{status.error.message}</ErrorBanner>}
          {status.data && !status.data.enabled && <ErrorBanner>The proxy is disabled. Turn on rbacProxyEnabled in Storage settings.</ErrorBanner>}
          {status.data && (
            <>
              <Endpoint label="Blob" endpoint={status.data.blob} />
              <Endpoint label="Queue" endpoint={status.data.queue} />
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-muted">
                <a className="btn h-7 px-2" href={rbacProxyService.caUrl} download="buswatch-local-ca.pem">
                  <Download size={12} /> Local CA
                </a>
                <span className="min-w-0 truncate font-mono text-[10px] text-faint" title={status.data.caPath}>{status.data.caPath}</span>
              </div>
              <p className="text-[11px] leading-relaxed text-faint">
                Point the app's account URL here and use <span className="font-mono text-muted">ManagedIdentityCredential</span> with the identity's client_id. Function Apps started from Functions get{' '}
                <span className="font-mono text-muted">IDENTITY_ENDPOINT</span> and trust this CA automatically; elsewhere use the identity's copied environment and{' '}
                <span className="font-mono text-muted">NODE_EXTRA_CA_CERTS</span> or a Java truststore with the CA. Roles are managed in{' '}
                <button className="text-act hover:underline" onClick={() => getBus().emit('shell:navigate', { module: 'gateway', params: {} })}>
                  Identity &amp; Gateway
                </button>
                .
              </p>
            </>
          )}
        </section>

        <section className="p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="label">Access log</span>
            <Pill>{status.data?.log.length ?? 0}</Pill>
            {denied > 0 && <Pill tone="danger">{denied} denied</Pill>}
            <span className="flex-1" />
            <div className="flex rounded border border-line p-0.5" role="tablist">
              {(['all', 'denied'] as const).map((value) => (
                <button key={value} role="tab" aria-selected={filter === value} className={cx('btn btn-ghost h-6 px-2 capitalize', filter === value && 'bg-raised text-fg')} onClick={() => setFilter(value)}>
                  {value}
                </button>
              ))}
            </div>
            <button className="icon-btn h-7 w-7" onClick={() => void clear()} title="Clear log" aria-label="Clear access log" disabled={!status.data?.log.length}>
              <Trash2 size={12} />
            </button>
          </div>
          {log.length === 0 ? (
            <EmptyState icon={<ShieldCheck size={18} />} title={filter === 'denied' ? 'No denied requests' : 'No requests yet'}>
              Every call that reaches the proxy shows up here with the principal, the action it needed and the role that allowed it.
            </EmptyState>
          ) : (
            <table className="w-full table-fixed text-left text-[11px]">
              <thead className="text-faint">
                <tr className="border-b border-line">
                  <th className="w-[64px] py-1 font-normal">Time</th>
                  <th className="w-[140px] py-1 font-normal">Principal</th>
                  <th className="w-[52px] py-1 font-normal">Method</th>
                  <th className="py-1 font-normal">Path</th>
                  <th className="w-[64px] py-1 font-normal">Action</th>
                  <th className="w-[44px] py-1 font-normal">Status</th>
                  <th className="w-[34%] py-1 font-normal">Role / reason</th>
                </tr>
              </thead>
              <tbody>
                {log.map((entry) => (
                  <tr key={entry.id} className="border-b border-line align-top hover:bg-surface">
                    <td className="py-1 font-mono text-faint">{entry.at.slice(11, 19)}</td>
                    <td className="truncate py-1 text-fg" title={entry.principal}>{name(entry.principal)}</td>
                    <td className="py-1 font-mono text-muted">{entry.method}</td>
                    <td className="truncate py-1 font-mono text-muted" title={decodeURIComponent(entry.path)}>
                      <span className="text-faint">{entry.service} </span>
                      {decodeURIComponent(entry.path).split('/').slice(2).join('/') || '/'}
                    </td>
                    <td className="py-1 font-mono text-muted">{entry.action}</td>
                    <td className={cx('py-1 font-mono', entry.decision === 'denied' ? 'text-[#FCA5A5]' : entry.status >= 400 ? 'text-warn' : 'text-ok')}>{entry.status}</td>
                    <td className={cx('truncate py-1', entry.decision === 'denied' ? 'text-[#FCA5A5]' : 'text-muted')} title={entry.reason ?? entry.role}>
                      {entry.role ?? entry.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    </main>
  )
}
