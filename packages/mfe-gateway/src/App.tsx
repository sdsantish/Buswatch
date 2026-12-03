import { useCallback, useEffect, useState } from 'react'
import { Network, Ticket } from 'lucide-react'
import {
  getBus,
  readStored,
  toast,
  useBreadcrumb,
  useRealtimeEvent,
  useRealtimeStatus,
  useRemoteParams,
  useRoom,
  writeStored,
  type BuswatchRemoteProps,
} from '@buswatch/shared-sdk'
import { ErrorBanner, SettingsDialog, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { STATE_KEY, gatewayApi, type GatewayView, type TokenEntry, type TrafficEntry } from './api'
import { LogsPanel, type LogTab } from './components/LogsPanel'
import { ResourcesPanel } from './components/ResourcesPanel'
import { TokenWorkbench, TrafficInspector } from './components/Workbench'
import './index.css'

type Exportable = Pick<GatewayView, 'apps' | 'apis' | 'keys'> & Partial<Pick<GatewayView, 'identities' | 'assignments'>>

export default function App(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  const connected = useRealtimeStatus()
  const tab: LogTab = params.tab === 'tokens' ? 'tokens' : 'traffic'
  const [view, setView] = useState<GatewayView>()
  const [error, setError] = useState<string | null>(null)
  const [traffic, setTraffic] = useState<TrafficEntry[]>([])
  const [tokens, setTokens] = useState<TokenEntry[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<TrafficEntry | null>(null)
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null)
  const [token, setToken] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)

  useRoom('gateway')

  // El estado del backend se refleja en el workspace (buswatch.gateway.state) para exportarlo.
  const applyView = useCallback((next: GatewayView) => {
    setView(next)
    setError(null)
    const exportable: Exportable = { apps: next.apps, apis: next.apis, keys: next.keys, identities: next.identities, assignments: next.assignments }
    writeStored(STATE_KEY, exportable)
  }, [])

  const loadState = useCallback(() => {
    gatewayApi
      .state()
      .then(applyView)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [applyView])

  const loadLogs = useCallback(() => {
    gatewayApi
      .logs()
      .then((logs) => {
        setTraffic(logs.traffic)
        setTokens(logs.tokens)
      })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    loadState()
    loadLogs()
  }, [loadState, loadLogs])

  useEffect(() => {
    if (connected) {
      loadState()
      loadLogs()
    }
  }, [connected, loadState, loadLogs])

  // Import del workspace: lo importado reemplaza el estado del gateway local.
  useEffect(
    () =>
      getBus().on('workspace:imported', ({ keys }) => {
        if (!keys.includes(STATE_KEY)) return
        const imported = readStored<Exportable | null>(STATE_KEY, null)
        if (!imported) return
        gatewayApi
          .importState(imported)
          .then((next) => {
            applyView(next)
            toast.success('Gateway state imported', { description: `${next.apps.length} apps · ${next.apis.length} APIs · ${next.keys.length} keys` })
          })
          .catch((failure: unknown) => toast.error('Could not import the gateway state', { description: failure instanceof Error ? failure.message : String(failure) }))
      }),
    [applyView],
  )

  useRealtimeEvent('gateway:state', () => loadState())
  useRealtimeEvent('gateway:traffic', (event) => {
    const entry = event.entry as TrafficEntry
    setTraffic((current) => [...current, entry].slice(-2000))
  })
  useRealtimeEvent('gateway:token', (event) => {
    const entry = event.entry as TokenEntry
    setTokens((current) => [...current, entry].slice(-2000))
  })
  useRealtimeEvent('gateway:cleared', (event) => {
    if (event.kind !== 'tokens') {
      setTraffic([])
      setSelected(null)
    }
    if (event.kind !== 'traffic') setTokens([])
  })
  useRealtimeEvent('config:reloaded', (event) => event.module === 'gateway' && loadState())

  useBreadcrumb('gateway', [tab === 'traffic' ? 'APIM traffic' : 'Token log', selected ? `${selected.method} ${selected.path}` : undefined])

  const clear = async () => {
    try {
      await gatewayApi.clearLogs(tab)
      toast.success(tab === 'traffic' ? 'Traffic log cleared' : 'Token log cleared')
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const workbench: 'token' | 'request' = selected ? 'request' : 'token'

  return (
    <div className="flex h-full min-h-0 w-full">
      <ResourcesPanel view={view} onChange={applyView} onOpenSettings={() => setSettingsOpen(true)} />
      <LogsPanel
        tab={tab}
        onTab={(next) => {
          setSelected(null)
          props.navigate(next === 'tokens' ? { tab: 'tokens' } : {}, { replace: true })
        }}
        traffic={traffic}
        tokens={tokens}
        query={query}
        onQuery={setQuery}
        onClear={() => void clear()}
        selectedId={selected?.id ?? selectedTokenId}
        onSelectTraffic={(entry) => setSelected(entry)}
        onSelectToken={(entry) => {
          setSelected(null)
          setSelectedTokenId(entry.id)
          if (entry.token) setToken(entry.token)
          else toast.info('That request was denied: no token to inspect', { description: entry.error })
        }}
      />
      <SidePanel id="gateway.main" side="right" defaultWidth={420} className="flex flex-col overflow-y-auto bg-surface">
        <div className="flex gap-1 border-b border-line p-2" role="tablist">
          <button role="tab" aria-selected={workbench === 'token'} className={cx('btn btn-ghost h-7 flex-1 justify-center', workbench === 'token' && 'bg-raised text-fg')} onClick={() => setSelected(null)}>
            <Ticket size={12} /> Token workbench
          </button>
          <button role="tab" aria-selected={workbench === 'request'} disabled={!selected} className={cx('btn btn-ghost h-7 flex-1 justify-center', workbench === 'request' && 'bg-raised text-fg')} title={selected ? undefined : 'Select a request in the traffic log'}>
            <Network size={12} /> Request inspector
          </button>
        </div>
        {error && (
          <div className="p-3">
            <ErrorBanner>{error}</ErrorBanner>
          </div>
        )}
        {selected ? <TrafficInspector key={selected.id} entry={selected} /> : <TokenWorkbench apps={view?.apps ?? []} token={token} onToken={setToken} />}
      </SidePanel>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/gateway"
        title="Gateway settings"
        fields={{
          tenantId: { label: 'Tenant', hint: 'Path segment of /entra/{tenant}/… and the tid claim.' },
          issuerBaseUrl: { label: 'Issuer base URL', hint: 'e.g. http://host.docker.internal:4000 when services validate from containers. Empty = the URL each request used.' },
          proxyTimeoutMs: { label: 'Proxy timeout (ms)' },
          logLimit: { label: 'Log size', hint: 'Entries kept per log.' },
        }}
      />
    </div>
  )
}
