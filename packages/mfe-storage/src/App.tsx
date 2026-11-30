import { useEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, Database, Search, Settings2, X } from 'lucide-react'
import { useBreadcrumb, useRealtimeEvent, useRemoteParams, useRoom, useTrace, type BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, SettingsDialog, SpinUpButton, StatusDot } from '@buswatch/shared-sdk/ui'
import './index.css'
import { blobApi } from './api'
import { ContainerList } from './components/ContainerList'
import { BlobBrowser } from './components/BlobBrowser'

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })

/** Contrato de Module Federation: ./App recibe BuswatchRemoteProps del shell. */
export default function App(props: BuswatchRemoteProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <StorageModule {...props} />
    </QueryClientProvider>
  )
}

function StorageModule(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  useRoom('storage')
  const trace = useTrace(props.trace)
  const searchRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const queryClient = useQueryClient()

  useRealtimeEvent('config:reloaded', (event) => {
    if (event.module === 'storage') void queryClient.invalidateQueries({ queryKey: ['blob'] })
  })

  const status = useQuery({ queryKey: ['blob', 'status'], queryFn: blobApi.status, refetchInterval: 15_000 })
  const containersQuery = useQuery({ queryKey: ['blob', 'containers'], queryFn: blobApi.containers, refetchInterval: 15_000 })

  // Deep-link: ?container=<name>&blob=<name>
  const container = params.container ?? null
  const blob = params.blob ?? null
  const containerExists = !!container && !!containersQuery.data?.some((item) => item.name === container)

  useBreadcrumb('storage', [container, blob])

  const tracedId = trace?.correlationId
  const previousTrace = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (tracedId) setFilter(tracedId)
    else if (previousTrace.current) setFilter((current) => (current === previousTrace.current ? '' : current))
    previousTrace.current = tracedId
  }, [tracedId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], .monaco-editor')
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const selectContainer = (name: string) => props.navigate({ container: name })
  const selectBlob = (name: string | null) =>
    props.navigate(name ? { container: container!, blob: name } : { container: container! }, { replace: true })

  return (
    <div className="flex h-full min-h-0 w-full">
      <aside className="flex w-[280px] shrink-0 flex-col border-r border-line bg-surface">
        <div className="space-y-2 p-3">
          <div className="flex items-center justify-between">
            <span className="label">Azurite · devstoreaccount1</span>
            <button className="icon-btn h-6 w-6" onClick={() => setSettingsOpen(true)} title="Connection settings (applied without restart)" aria-label="Storage settings">
              <Settings2 size={13} />
            </button>
          </div>
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setSearch('')
                  event.currentTarget.blur()
                }
              }}
              placeholder="Filter containers"
              className="input pl-7 pr-8"
              spellCheck={false}
            />
            <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
              {search ? (
                <button className="icon-btn h-5 w-5" onClick={() => setSearch('')} aria-label="Clear filter">
                  <X size={12} />
                </button>
              ) : (
                <span className="kbd">/</span>
              )}
            </span>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <ContainerList
            containers={containersQuery.data ?? []}
            error={containersQuery.error?.message ?? (status.data?.status === 'down' ? 'Azurite is not reachable.' : undefined)}
            loading={containersQuery.isPending}
            search={search}
            selected={container}
            onSelect={selectContainer}
          />
        </div>
        <footer className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-2xs text-faint" title={status.data?.detail}>
          <StatusDot status={status.data ? status.data.status : 'pending'} />
          <span className="flex-1 truncate">Azurite blob</span>
          <span className="font-mono tabular-nums">
            {!status.data ? 'checking' : status.data.status === 'up' ? `${status.data.latencyMs} ms` : 'offline'}
          </span>
        </footer>
      </aside>

      {status.data?.status === 'down' ? (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          <div className="w-[460px] space-y-3">
            <EmptyState icon={<Database size={18} />} title="Azurite is not reachable">
              The API tried <span className="font-mono text-muted">{status.data.endpoint}</span>.
            </EmptyState>
            <ErrorBanner>{status.data.detail}</ErrorBanner>
            <div className="flex justify-center gap-2">
              <SpinUpButton service="storage" label="Start Azurite" onReady={() => void queryClient.invalidateQueries({ queryKey: ['blob'] })} />
              <button className="btn" onClick={() => setSettingsOpen(true)}>
                <Settings2 size={12} /> Connection settings
              </button>
            </div>
          </div>
        </main>
      ) : container && containerExists ? (
        <BlobBrowser
          key={container}
          container={container}
          selected={blob}
          onSelect={selectBlob}
          filter={filter}
          onFilterChange={setFilter}
          tracedId={tracedId}
        />
      ) : (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          <EmptyState icon={<Archive size={18} />} title={container && containersQuery.isSuccess ? `Container “${container}” not found` : 'Select a container'}>
            Pick a container on the left or create a new one. Blob counts and sizes come straight from Azurite.
          </EmptyState>
        </main>
      )}
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/storage"
        title="Storage"
        fields={{
          connectionString: { label: 'Connection string', hint: 'Used by the API to reach Azurite. A new BlobServiceClient is created on apply.', secret: true },
          publicBlobEndpoint: { label: 'Public blob endpoint', hint: 'Host the browser uses for copied SAS URLs.' },
        }}
      />
    </div>
  )
}
