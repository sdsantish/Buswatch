import { useEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  hotConfigApi,
  toast,
  useBreadcrumb,
  useRealtimeEvent,
  useRealtimeStatus,
  useRemoteParams,
  useRoom,
  useStoredState,
  useTrace,
  type BuswatchRemoteProps,
} from '@buswatch/shared-sdk'
import { SettingsDialog } from '@buswatch/shared-sdk/ui'
import { DEFAULT_HOSTS, HOSTS_KEY, LOCAL_PREFIX, functionsApi, localAppsApi, localHost, type FunctionHost, type FunctionsConfig, type HostStatus, type LocalApp } from './api'
import { LocalAppActions, LocalAppView, LocalAppsSection } from './components/LocalApps'
import { FunctionsPanel } from './components/FunctionsPanel'
import { HostsPanel } from './components/HostsPanel'
import { RunnerPanel, type HistoryEntry } from './components/RunnerPanel'
import './index.css'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
const configApi = hotConfigApi<FunctionsConfig>('/api/functions')
/** Consecutive failed polls a host that was Running may miss before the view shows it offline. */
const STATUS_GRACE = 3

function FunctionsModule(props: BuswatchRemoteProps) {
  const client = useQueryClient()
  const params = useRemoteParams(props)
  const trace = useTrace()
  const [hosts, setHosts] = useStoredState<FunctionHost[]>(HOSTS_KEY, DEFAULT_HOSTS)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)

  useRoom('functions')
  const config = useQuery({ queryKey: ['functions', 'config'], queryFn: configApi.get })
  useRealtimeEvent('config:reloaded', (event) => event.module === 'functions' && void client.invalidateQueries({ queryKey: ['functions'] }))
  const pollMs = config.data?.config.statusPollMs ?? 5000

  // Function Apps locales: el backend las compila, levanta y vigila; se presentan como hosts (id app:<id>).
  const appsQuery = useQuery({ queryKey: ['functions', 'apps'], queryFn: localAppsApi.list })
  const apps = appsQuery.data ?? []
  // A backend restart stops the local apps and drops their state: after reconnecting, reload it so no
  // app keeps showing a status the backend no longer has.
  const connected = useRealtimeStatus()
  const wasConnected = useRef(connected)
  useEffect(() => {
    if (connected && !wasConnected.current) void client.invalidateQueries({ queryKey: ['functions'] })
    wasConnected.current = connected
  }, [connected, client])
  useRealtimeEvent('functions:app', (event) => {
    const app = event.app as LocalApp
    client.setQueryData<LocalApp[]>(['functions', 'apps'], (current = []) =>
      event.removed ? current.filter((item) => item.id !== app.id) : current.some((item) => item.id === app.id) ? current.map((item) => (item.id === app.id ? app : item)) : [...current, app],
    )
    if (app.status === 'running') void client.invalidateQueries({ queryKey: ['functions', 'status'] })
    if (app.status === 'crashed') toast.error(`${app.name} stopped`, { description: app.detail })
  })
  useRealtimeEvent('functions:log', (event) => {
    client.setQueryData<{ lines: string[] }>(['functions', 'logs', event.appId], (current) => ({ lines: [...(event.reset ? [] : (current?.lines ?? [])), ...event.lines].slice(-5000) }))
  })
  const allHosts = [...apps.map(localHost), ...hosts]
  const selectedHost = allHosts.find((host) => host.id === params.host) ?? allHosts[0] ?? null
  const selectedApp = selectedHost?.id.startsWith(LOCAL_PREFIX) ? apps.find((app) => `${LOCAL_PREFIX}${app.id}` === selectedHost.id) ?? null : null
  const logsQuery = useQuery({ queryKey: ['functions', 'logs', selectedApp?.id], queryFn: () => localAppsApi.logs(selectedApp!.id), enabled: Boolean(selectedApp) })

  const statusQueries = useQueries({
    queries: allHosts.map((host) => ({
      queryKey: ['functions', 'status', host.id, host.host, host.port, host.masterKey ?? ''],
      queryFn: () => functionsApi.status(host),
      refetchInterval: pollMs,
    })),
  })
  // One missed poll (host busy, GC pause, restart) must not throw the user out of the function view: keep
  // the last Running sample, flagged as degraded, until STATUS_GRACE polls in a row fail. A local app that
  // the backend reports as stopped or crashed is authoritative and shows at once.
  const stability = useRef(new Map<string, { at: number; misses: number; last?: HostStatus }>())
  const statuses: Record<string, HostStatus | undefined> = Object.fromEntries(
    allHosts.map((host, index) => {
      const query = statusQueries[index]
      const data = query?.data
      if (!data) return [host.id, data]
      const entry = stability.current.get(host.id) ?? { at: 0, misses: 0 }
      if (query.dataUpdatedAt !== entry.at) {
        entry.at = query.dataUpdatedAt
        if (data.status === 'Running') Object.assign(entry, { misses: 0, last: data })
        else entry.misses += 1
        stability.current.set(host.id, entry)
      }
      const app = host.id.startsWith(LOCAL_PREFIX) ? apps.find((item) => `${LOCAL_PREFIX}${item.id}` === host.id) : undefined
      const appDown = app !== undefined && app.status !== 'running'
      if (data.status !== 'Running' && entry.last && entry.misses < STATUS_GRACE && !appDown) {
        return [host.id, { ...entry.last, degraded: `Not answering (${entry.misses}/${STATUS_GRACE}): ${data.error ?? data.status}` }]
      }
      return [host.id, data]
    }),
  )
  // The backend says a local app runs but its host stopped answering: reload the apps to resync.
  const staleApps = apps.some((app) => app.status === 'running' && stability.current.get(`${LOCAL_PREFIX}${app.id}`)?.misses === STATUS_GRACE)
  useEffect(() => {
    if (staleApps) void client.invalidateQueries({ queryKey: ['functions', 'apps'] })
  }, [staleApps, client])
  const selectedStatus = selectedHost ? statuses[selectedHost.id] : undefined
  const running = selectedStatus?.status === 'Running'

  const functionsQuery = useQuery({
    queryKey: ['functions', 'list', selectedHost?.id, selectedHost?.host, selectedHost?.port, selectedHost?.masterKey ?? ''],
    queryFn: () => functionsApi.list(selectedHost!),
    enabled: Boolean(selectedHost) && running,
  })
  const functions = functionsQuery.data ?? []
  const selectedFn = functions.find((fn) => fn.name === params.fn) ?? null

  useBreadcrumb('functions', [selectedHost?.name, params.view === 'logs' ? 'Logs' : selectedFn?.name])
  // Una app local que no corre (o si se piden sus logs) muestra su estado y log en lugar de las funciones.
  const showAppView = selectedApp && (params.view === 'logs' || selectedApp.status !== 'running')

  const go = (next: { host?: string; fn?: string | null; view?: 'logs' }, replace = false) => {
    const merged: Record<string, string> = {}
    const hostId = next.host ?? selectedHost?.id
    if (hostId) merged.host = hostId
    const fn = next.fn === undefined ? (next.host && next.host !== selectedHost?.id ? null : params.fn) : next.fn
    if (fn) merged.fn = fn
    if (next.view) merged.view = next.view
    props.navigate(merged, { replace })
  }

  return (
    <div className="flex h-full min-h-0 w-full">
      <HostsPanel
        hosts={hosts}
        statuses={statuses}
        selectedId={selectedHost?.id ?? null}
        fetching={statusQueries.some((query) => query.isFetching)}
        onSelect={(id) => go({ host: id })}
        onAdd={(host) => {
          setHosts((current) => [...current, host])
          go({ host: host.id, fn: null })
        }}
        onRemove={(id) => {
          setHosts((current) => current.filter((host) => host.id !== id))
          if (id === selectedHost?.id) props.navigate({}, { replace: true })
        }}
        onRefresh={() => void client.invalidateQueries({ queryKey: ['functions'] })}
        onOpenSettings={() => setSettingsOpen(true)}
        top={<LocalAppsSection apps={apps} selectedId={selectedHost?.id ?? null} onSelect={(id) => go({ host: id })} onCreated={(app) => go({ host: `${LOCAL_PREFIX}${app.id}`, fn: null })} />}
      />
      {showAppView ? (
        <LocalAppView app={selectedApp} lines={logsQuery.data?.lines ?? []} onShowFunctions={selectedApp.status === 'running' ? () => go({ host: selectedHost!.id }, true) : undefined} />
      ) : (
      <FunctionsPanel
        host={selectedHost}
        status={selectedStatus}
        functions={functions}
        loading={functionsQuery.isPending && running}
        error={functionsQuery.error?.message}
        selected={selectedFn?.name ?? null}
        onSelect={(name) => go({ fn: name }, true)}
        onStarted={() => void client.invalidateQueries({ queryKey: ['functions', 'status'] })}
        headerExtra={
          selectedApp && (
            <span className="flex shrink-0 items-center gap-1.5">
              <button className="btn h-7 px-2" onClick={() => go({ host: selectedHost!.id, view: 'logs' }, true)}>
                Logs
              </button>
              <LocalAppActions app={selectedApp} />
            </span>
          )
        }
      />
      )}
      <RunnerPanel
        host={selectedHost}
        fn={selectedFn}
        running={running}
        trace={trace}
        history={history}
        onRecord={(entry) => setHistory((current) => [entry, ...current].slice(0, 100))}
        onClearHistory={() => setHistory([])}
      />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/functions"
        title="Functions settings"
        fields={{
          requestTimeoutMs: { label: 'Request timeout (ms)', hint: 'Applies to /admin calls and HTTP invocations.' },
          statusPollMs: { label: 'Status poll interval (ms)', hint: 'How often every host is checked.' },
        }}
      />
    </div>
  )
}

export default function App(props: BuswatchRemoteProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <FunctionsModule {...props} />
    </QueryClientProvider>
  )
}
