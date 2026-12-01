import { useState } from 'react'
import { QueryClient, QueryClientProvider, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  hotConfigApi,
  useBreadcrumb,
  useRealtimeEvent,
  useRemoteParams,
  useRoom,
  useStoredState,
  useTrace,
  type BuswatchRemoteProps,
} from '@buswatch/shared-sdk'
import { SettingsDialog } from '@buswatch/shared-sdk/ui'
import { DEFAULT_HOSTS, HOSTS_KEY, functionsApi, type FunctionHost, type FunctionsConfig } from './api'
import { FunctionsPanel } from './components/FunctionsPanel'
import { HostsPanel } from './components/HostsPanel'
import { RunnerPanel, type HistoryEntry } from './components/RunnerPanel'
import './index.css'

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
const configApi = hotConfigApi<FunctionsConfig>('/api/functions')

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

  const selectedHost = hosts.find((host) => host.id === params.host) ?? hosts[0] ?? null

  const statusQueries = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ['functions', 'status', host.id, host.host, host.port, host.masterKey ?? ''],
      queryFn: () => functionsApi.status(host),
      refetchInterval: pollMs,
    })),
  })
  const statuses = Object.fromEntries(hosts.map((host, index) => [host.id, statusQueries[index]?.data]))
  const selectedStatus = selectedHost ? statuses[selectedHost.id] : undefined
  const running = selectedStatus?.status === 'Running'

  const functionsQuery = useQuery({
    queryKey: ['functions', 'list', selectedHost?.id, selectedHost?.host, selectedHost?.port, selectedHost?.masterKey ?? ''],
    queryFn: () => functionsApi.list(selectedHost!),
    enabled: Boolean(selectedHost) && running,
  })
  const functions = functionsQuery.data ?? []
  const selectedFn = functions.find((fn) => fn.name === params.fn) ?? null

  useBreadcrumb('functions', [selectedHost?.name, selectedFn?.name])

  const go = (next: { host?: string; fn?: string | null }, replace = false) => {
    const merged: Record<string, string> = {}
    const hostId = next.host ?? selectedHost?.id
    if (hostId) merged.host = hostId
    const fn = next.fn === undefined ? (next.host && next.host !== selectedHost?.id ? null : params.fn) : next.fn
    if (fn) merged.fn = fn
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
      />
      <FunctionsPanel
        host={selectedHost}
        status={selectedStatus}
        functions={functions}
        loading={functionsQuery.isPending && running}
        error={functionsQuery.error?.message}
        selected={selectedFn?.name ?? null}
        onSelect={(name) => go({ fn: name }, true)}
        onStarted={() => void client.invalidateQueries({ queryKey: ['functions', 'status'] })}
      />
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
