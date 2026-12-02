import { useCallback, useEffect, useState } from 'react'
import { FlaskConical } from 'lucide-react'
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
import { EmptyState, ErrorBanner, SettingsDialog, SidePanel } from '@buswatch/shared-sdk/ui'
import { STATE_KEY, sandboxApi, type SandboxState, type TrafficEntry } from './api'
import { CollectionsPanel, type Selection } from './components/CollectionsPanel'
import { TrafficPanel, type Direction } from './components/TrafficPanel'
import { EndpointEditor, ExchangeView, WebhookEditor } from './components/Workbench'
import './index.css'

export default function App(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  const connected = useRealtimeStatus()
  const [state, setState] = useState<SandboxState>()
  const [mockBase, setMockBase] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [traffic, setTraffic] = useState<TrafficEntry[]>([])
  const [direction, setDirection] = useState<Direction>('all')
  const [namespace, setNamespace] = useState('')
  const [query, setQuery] = useState('')
  const [entry, setEntry] = useState<TrafficEntry | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const selection: Selection = params.endpoint ? { kind: 'endpoint', id: params.endpoint } : params.webhook ? { kind: 'webhook', id: params.webhook } : null

  useRoom('sandbox')

  const applyState = useCallback((next: SandboxState) => {
    setState(next)
    setError(null)
    const { integrations, endpoints, webhooks } = next
    writeStored(STATE_KEY, { integrations, endpoints, webhooks })
  }, [])

  const load = useCallback(() => {
    sandboxApi
      .state()
      .then(({ mockBase: base, ...next }) => {
        setMockBase(base)
        applyState(next)
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
    sandboxApi
      .logs()
      .then(setTraffic)
      .catch(() => undefined)
  }, [applyState])

  useEffect(() => {
    if (connected || !state) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])

  useRealtimeEvent('sandbox:state', () =>
    sandboxApi
      .state()
      .then(({ mockBase: _base, ...next }) => applyState(next))
      .catch(() => undefined),
  )
  useRealtimeEvent('sandbox:traffic', (event) => setTraffic((current) => [...current, event.entry as TrafficEntry].slice(-2000)))
  useRealtimeEvent('sandbox:cleared', () => {
    setTraffic([])
    setEntry(null)
  })

  useEffect(
    () =>
      getBus().on('workspace:imported', ({ keys }) => {
        if (!keys.includes(STATE_KEY)) return
        const imported = readStored<SandboxState | null>(STATE_KEY, null)
        if (!imported) return
        sandboxApi
          .importState(imported)
          .then((next) => {
            applyState(next)
            toast.success('Sandbox imported', { description: `${next.integrations.length} integrations · ${next.endpoints.length} endpoints · ${next.webhooks.length} webhooks` })
          })
          .catch((failure: unknown) => toast.error('Could not import the sandbox', { description: failure instanceof Error ? failure.message : String(failure) }))
      }),
    [applyState],
  )

  const select = (next: Selection) => {
    setEntry(null)
    props.navigate(next ? { [next.kind]: next.id } : {}, { replace: true })
  }

  const endpoint = selection?.kind === 'endpoint' ? state?.endpoints.find((item) => item.id === selection.id) : undefined
  const webhook = selection?.kind === 'webhook' ? state?.webhooks.find((item) => item.id === selection.id) : undefined
  const integration = state?.integrations.find((item) => item.id === (endpoint ?? webhook)?.integrationId)

  useBreadcrumb('sandbox', [integration?.name, endpoint ? `${endpoint.method} ${endpoint.path}` : webhook?.name, entry ? `${entry.method} ${entry.url}` : undefined])

  return (
    <div className="flex h-full min-h-0 w-full">
      <CollectionsPanel state={state} mockBase={mockBase} selection={selection} onSelect={select} onChange={applyState} />
      <TrafficPanel
        entries={traffic}
        integrations={state?.integrations ?? []}
        direction={direction}
        onDirection={setDirection}
        namespace={namespace}
        onNamespace={setNamespace}
        query={query}
        onQuery={setQuery}
        onClear={() =>
          void sandboxApi
            .clearLogs()
            .then(() => toast.success('Traffic cleared'))
            .catch((failure: unknown) => toast.error(failure instanceof Error ? failure.message : String(failure)))
        }
        selectedId={entry?.id ?? null}
        onSelect={setEntry}
      />
      <SidePanel id="sandbox.main" side="right" defaultWidth={420} className="flex flex-col overflow-y-auto bg-surface">
        <div className="flex items-center justify-between border-b border-line px-3 py-2">
          <span className="label">{entry ? 'Exchange' : endpoint ? 'Mock rules' : webhook ? 'Webhook' : 'Workbench'}</span>
          <button className="btn btn-ghost h-6 px-2 text-[11px]" onClick={() => setSettingsOpen(true)}>
            Settings
          </button>
        </div>
        {error && (
          <div className="p-3">
            <ErrorBanner>{error}</ErrorBanner>
          </div>
        )}
        {entry ? (
          <ExchangeView key={entry.id} entry={entry} />
        ) : endpoint && integration ? (
          <EndpointEditor key={endpoint.id} endpoint={endpoint} namespace={integration.namespace} mockBase={mockBase} onChange={applyState} />
        ) : webhook ? (
          <WebhookEditor key={webhook.id} webhook={webhook} onChange={applyState} />
        ) : (
          <EmptyState icon={<FlaskConical size={18} />} title="Select something">
            Pick a mock endpoint to edit its scenarios, a webhook to send it, or a traffic row to inspect the exchange.
          </EmptyState>
        )}
      </SidePanel>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/sandbox"
        title="Sandbox settings"
        fields={{
          logLimit: { label: 'Traffic log size' },
          dispatchTimeoutMs: { label: 'Webhook timeout (ms)' },
          maxLatencyMs: { label: 'Max simulated latency (ms)', hint: 'Caps the latency of every scenario.' },
        }}
      />
    </div>
  )
}
