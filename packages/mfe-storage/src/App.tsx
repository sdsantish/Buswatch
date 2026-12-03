import { useEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, Database } from 'lucide-react'
import { useBreadcrumb, useRealtimeEvent, useRemoteParams, useRoom, useTrace, type BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, SettingsDialog, SpinUpButton } from '@buswatch/shared-sdk/ui'
import './index.css'
import { azuriteService } from './services/azuriteService'
import { useUploader } from './hooks/useUploader'
import { ContainersPanel } from './components/ContainersPanel'
import { HierarchyExplorer } from './components/HierarchyExplorer'
import { BlobInspector } from './components/BlobInspector'
import { UploadWorkbench } from './components/UploadWorkbench'
import { RbacProxyView } from './components/RbacProxyView'

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })

/** Contrato de Module Federation: ./App recibe BuswatchRemoteProps del shell. */
export default function App(props: BuswatchRemoteProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <StorageModule {...props} />
    </QueryClientProvider>
  )
}

/** Normaliza un prefijo de carpeta virtual: sin "/" inicial y terminado en "/". */
function folderOf(value: string | undefined): string {
  const clean = (value ?? '').replace(/^\/+/, '')
  return clean && !clean.endsWith('/') ? `${clean}/` : clean
}

function StorageModule(props: BuswatchRemoteProps) {
  const queryClient = useQueryClient()
  const params = useRemoteParams(props)
  const trace = useTrace(props.trace)
  const [filter, setFilter] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const uploader = useUploader()
  useRoom('storage')

  const status = useQuery({ queryKey: ['blob', 'status'], queryFn: azuriteService.status, refetchInterval: 15_000 })
  const containersQuery = useQuery({ queryKey: ['blob', 'containers'], queryFn: azuriteService.containers, refetchInterval: 30_000 })

  // Deep-link: ?container=<c>&prefix=<carpeta/>&blob=<ruta>. Un blob sin prefix abre su carpeta.
  const container = params.container ?? null
  const blob = params.blob ?? null
  const prefix = params.prefix !== undefined ? folderOf(params.prefix) : blob?.includes('/') ? blob.slice(0, blob.lastIndexOf('/') + 1) : ''
  const containerExists = !!container && !!containersQuery.data?.some((item) => item.name === container)

  const proxyOpen = params.view === 'proxy'
  useBreadcrumb('storage', proxyOpen ? ['RBAC proxy'] : [container, ...prefix.split('/').filter(Boolean), blob ? blob.split('/').pop() : null])

  // Push del backend: refrescar solo lo afectado por la operación.
  useRealtimeEvent('storage:changed', (event) => {
    void queryClient.invalidateQueries({ queryKey: ['blob', 'containers'] })
    if (event.action === 'container-deleted' && event.container === container) props.navigate({}, { replace: true })
    void queryClient.invalidateQueries({ queryKey: ['blob', 'list', event.container] })
    void queryClient.invalidateQueries({ queryKey: ['blob', 'container', event.container] })
    for (const name of event.names) {
      void queryClient.invalidateQueries({ queryKey: ['blob', 'props', event.container, name] })
    }
    if (event.action === 'deleted' && event.container === container && blob && event.names.includes(blob)) {
      props.navigate({ container, prefix }, { replace: true })
    }
  })
  useRealtimeEvent('config:reloaded', (event) => {
    if (event.module === 'storage') void queryClient.invalidateQueries({ queryKey: ['blob'] })
  })

  // Rastreo global: el id recibido filtra los blobs del nivel actual.
  const tracedId = trace?.correlationId
  const previousTrace = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (tracedId) setFilter(tracedId)
    else if (previousTrace.current) setFilter((current) => (current === previousTrace.current ? '' : current))
    previousTrace.current = tracedId
  }, [tracedId])

  const go = (next: { container?: string | null; prefix?: string; blob?: string | null }, replace = false) => {
    const target: Record<string, string> = {}
    const nextContainer = next.container === undefined ? container : next.container
    if (nextContainer) target.container = nextContainer
    const nextPrefix = next.prefix ?? (next.container !== undefined && next.container !== container ? '' : prefix)
    if (nextPrefix) target.prefix = nextPrefix
    if (next.blob) target.blob = next.blob
    props.navigate(target, { replace })
  }

  const upload = async (files: File[], targetPrefix: string) => {
    if (!container) return
    const uploaded = await uploader.upload(container, files, { prefix: targetPrefix })
    if (uploaded?.length === 1) go({ prefix: targetPrefix, blob: uploaded[0].name })
  }

  const down = status.data?.status === 'down'

  return (
    <div className="flex h-full min-h-0 w-full">
      <ContainersPanel
        containers={containersQuery.data ?? []}
        error={containersQuery.error?.message ?? (down ? 'Azurite is not reachable.' : undefined)}
        loading={containersQuery.isPending && !down}
        fetching={containersQuery.isFetching || status.isFetching}
        health={status.data}
        selected={container}
        onSelect={(name) => go({ container: name, prefix: '', blob: null })}
        onDeleted={(name) => name === container && props.navigate({}, { replace: true })}
        onOpenSettings={() => setSettingsOpen(true)}
        proxyOpen={proxyOpen}
        onOpenProxy={() => props.navigate({ view: 'proxy' })}
      />

      {proxyOpen ? (
        <RbacProxyView onClose={() => props.navigate({}, { replace: true })} />
      ) : down ? (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          <div className="w-[460px] space-y-3">
            <EmptyState icon={<Database size={18} />} title="Azurite is not reachable">
              The API tried <span className="font-mono text-muted">{status.data?.endpoint}</span>.
            </EmptyState>
            <ErrorBanner>{status.data?.detail}</ErrorBanner>
            <div className="flex justify-center">
              <SpinUpButton
                service="storage"
                label="Spin Up Azurite"
                ensure={azuriteService.ensureUp}
                room="storage"
                onReady={() => void queryClient.invalidateQueries({ queryKey: ['blob'] })}
              />
            </div>
          </div>
        </main>
      ) : container && containerExists ? (
        <>
          <HierarchyExplorer
            key={container}
            container={container}
            prefix={prefix}
            onNavigate={(next) => go({ prefix: next, blob: null })}
            selectedBlob={blob}
            onSelectBlob={(name) => go({ blob: name }, true)}
            filter={filter}
            onFilterChange={setFilter}
            tracedId={tracedId}
            jobs={uploader.jobs}
            onUpload={(files, target) => void upload(files, target)}
            onShowUploader={() => go({ blob: null }, true)}
          />
          {blob ? (
            <BlobInspector
              key={`${container}/${blob}`}
              container={container}
              name={blob}
              onClose={() => go({ blob: null }, true)}
              onDeleted={() => go({ blob: null }, true)}
              onReplace={(file) => void uploader.upload(container, [file], { replaceName: blob })}
            />
          ) : (
            <UploadWorkbench
              key={`${container}/${prefix}`}
              container={container}
              prefix={prefix}
              jobs={uploader.jobs}
              onUpload={(files, target) => void upload(files, target)}
              onCreated={(name) => go({ prefix: name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '', blob: name })}
            />
          )}
        </>
      ) : (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          <EmptyState icon={<Archive size={18} />} title={container && containersQuery.isSuccess ? `Container “${container}” not found` : 'Select a container'}>
            Pick a container on the left or create one with <span className="font-mono text-muted">+ Container</span>. Counts, sizes and access levels come from Azurite.
          </EmptyState>
        </main>
      )}

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/storage"
        title="Storage"
        fields={{
          connectionString: { label: 'Connection string', hint: 'Azurite endpoint and account. A new BlobServiceClient is created on apply.', secret: true },
          publicBlobEndpoint: { label: 'Public blob endpoint', hint: 'Host the browser uses for copied URLs and SAS links.' },
          containerName: { label: 'Container name', hint: 'Spin Up Azurite starts this container (or reuses one running the same image).' },
          image: { label: 'Image' },
          composeFile: { label: 'docker-compose file', hint: 'Fallback when the Docker API is not reachable (e.g. Docker inside WSL).' },
          composeService: { label: 'Compose service' },
          rbacProxyEnabled: { label: 'RBAC proxy', hint: 'HTTPS proxy for Blob and Queue that requires an Entra token and role assignments.' },
          rbacProxyBlobPort: { label: 'RBAC proxy blob port' },
          rbacProxyQueuePort: { label: 'RBAC proxy queue port' },
          identityUrl: { label: 'Identity & Gateway URL', hint: 'Where the proxy reads the signing keys and role assignments.' },
        }}
      />
    </div>
  )
}
