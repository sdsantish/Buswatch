import { useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { Boxes, Rocket, ScrollText, SlidersHorizontal } from 'lucide-react'
import { getBus, hotConfigApi, readStored, toast, useBreadcrumb, useRealtimeEvent, useRemoteParams, useRoom, writeStored, type BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, SettingsDialog, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import './index.css'
import { STATE_KEY, acaApi, type Revision, type RevisionTemplate, type WorkspaceState } from './api'
import { AppsExplorer } from './components/AppsExplorer'
import { AppOverview, type OverviewTab } from './components/AppOverview'
import { DeployWorkbench } from './components/DeployWorkbench'
import { LiveLogs } from './components/LiveLogs'

const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })

/** Contrato de Module Federation: ./App recibe BuswatchRemoteProps del shell. */
export default function App(props: BuswatchRemoteProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <ContainerAppsModule {...props} />
    </QueryClientProvider>
  )
}

type Panel = 'deploy' | 'logs'

function ContainerAppsModule(props: BuswatchRemoteProps) {
  const client = useQueryClient()
  const params = useRemoteParams(props)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [editFrom, setEditFrom] = useState<{ template: RevisionTemplate; from?: string } | null>(null)
  const [deployLines, setDeployLines] = useState<Record<string, string[]>>({})
  useRoom('container-apps')

  // Deep link: ?env=<environment>&app=<name>&tab=revisions|scale&panel=deploy|logs&replica=<name>&new=1
  const environment = params.env ?? null
  const creating = params.new === '1'
  const selected = creating ? null : params.app ?? null
  const tab: OverviewTab = params.tab === 'scale' ? 'scale' : 'revisions'
  const panel: Panel = params.panel === 'logs' ? 'logs' : 'deploy'

  const status = useQuery({ queryKey: ['aca', 'status'], queryFn: acaApi.status, refetchInterval: 30_000 })
  const overview = useQuery({ queryKey: ['aca', 'overview'], queryFn: acaApi.overview, refetchInterval: 10_000 })
  const detail = useQuery({ queryKey: ['aca', 'app', selected], queryFn: () => acaApi.detail(selected!), enabled: Boolean(selected), refetchInterval: 5_000, retry: false })
  const config = useQuery({ queryKey: ['aca', 'config'], queryFn: () => hotConfigApi<{ maxReplicas: number }>('/api/container-apps').get() })
  const maxReplicas = config.data?.config.maxReplicas ?? 5

  useBreadcrumb('container-apps', [environment ?? 'All Environments', creating ? 'New app' : selected])

  const go = (next: Record<string, string | null | undefined>, replace = false) => {
    const merged: Record<string, string> = {}
    const all = { env: environment, app: selected, tab: params.tab, panel: params.panel, replica: params.replica, ...next }
    for (const [key, value] of Object.entries(all)) if (value) merged[key] = value
    props.navigate(merged, { replace })
  }

  // The backend's deploy log is the base; live lines are appended until the next refetch replaces it.
  useEffect(() => {
    if (detail.data) setDeployLines((current) => ({ ...current, [detail.data.name]: detail.data.deployLog }))
  }, [detail.data])

  useRealtimeEvent('container-apps:deploy', (event) => {
    if (event.line !== undefined) setDeployLines((current) => ({ ...current, [event.app]: event.phase === 'image' && event.line?.startsWith('▸') ? [event.line] : [...(current[event.app] ?? []), event.line!].slice(-800) }))
    if (event.phase === 'done') toast.success(`${event.app}: ${event.revision.split('--').pop()} is active`)
    if (event.phase === 'failed') toast.error(`${event.app}: ${event.revision.split('--').pop()} failed`, { description: event.line?.replace(/^✗ /, '') })
  })
  useRealtimeEvent('container-apps:changed', (event) => {
    void client.invalidateQueries({ queryKey: ['aca', 'overview'] })
    if (event.app) void client.invalidateQueries({ queryKey: ['aca', 'app', event.app] })
    if (event.removed && event.app === selected) go({ app: null, panel: null, replica: null }, true)
  })
  useRealtimeEvent('config:reloaded', (event) => {
    if (event.module === 'container-apps') void client.invalidateQueries({ queryKey: ['aca'] })
  })

  // Workspace: the definitions are mirrored to buswatch.container-apps.state after every change.
  const signature = JSON.stringify(overview.data?.apps.map((app) => [app.name, app.activeRevision, app.replicas.desired, app.latestRevision?.name]) ?? null) + JSON.stringify(overview.data?.environments.map((item) => item.name))
  useEffect(() => {
    if (!overview.data) return
    void acaApi.state().then((state) => writeStored(STATE_KEY, state)).catch(() => undefined)
  }, [signature, overview.data])
  useEffect(
    () =>
      getBus().on('workspace:imported', ({ keys }) => {
        if (!keys.includes(STATE_KEY)) return
        const imported = readStored<WorkspaceState | null>(STATE_KEY, null)
        if (!imported) return
        acaApi
          .importState(imported)
          .then((next) => {
            void client.invalidateQueries({ queryKey: ['aca'] })
            toast.success('Container Apps imported', { description: `${next.environments.length} environment(s) · ${next.apps.length} app(s); active revisions are deploying` })
          })
          .catch((failure: unknown) => toast.error('Could not import Container Apps', { description: failure instanceof Error ? failure.message : String(failure) }))
      }),
    [client],
  )

  const app = detail.data
  const active = app?.revisions.find((revision) => revision.active)
  const base = editFrom ?? (active ? { template: active.template, from: active.name } : null)
  const docker = status.data?.status === 'down' ? status.data.detail : undefined

  return (
    <div className="flex h-full min-h-0 w-full">
      <AppsExplorer
        environments={overview.data?.environments ?? []}
        apps={overview.data?.apps ?? []}
        environment={environment}
        selected={selected}
        error={docker ? `Docker is not reachable: ${docker}` : overview.error?.message}
        fetching={overview.isFetching}
        onEnvironment={(name) => go({ env: name, app: null, new: null, replica: null })}
        onSelect={(name) => {
          setEditFrom(null)
          go({ app: name, new: null, replica: null })
        }}
        onDeploy={() => {
          setEditFrom(null)
          go({ new: '1', app: null, panel: 'deploy', replica: null })
        }}
        onChanged={() => void client.invalidateQueries({ queryKey: ['aca', 'overview'] })}
        onRefresh={() => void client.invalidateQueries({ queryKey: ['aca'] })}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {selected ? (
        <AppOverview
          app={app}
          error={detail.error?.message}
          tab={tab}
          maxReplicas={maxReplicas}
          selectedReplica={panel === 'logs' ? params.replica ?? null : null}
          onTab={(next) => go({ tab: next }, true)}
          onEditRevision={(revision: Revision) => {
            setEditFrom({ template: revision.template, from: revision.name })
            go({ panel: 'deploy' }, true)
          }}
          onLogs={(replica) => go({ panel: 'logs', replica }, true)}
          onDeleted={() => go({ app: null, panel: null, replica: null })}
          onChanged={() => {
            void client.invalidateQueries({ queryKey: ['aca', 'overview'] })
            void client.invalidateQueries({ queryKey: ['aca', 'app', selected] })
          }}
        />
      ) : (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          {docker ? (
            <div className="w-[440px]">
              <ErrorBanner>Docker is not reachable: {docker}</ErrorBanner>
            </div>
          ) : (
            <EmptyState icon={<Boxes size={18} />} title={creating ? 'New Container App' : 'Select a Container App'}>
              {creating
                ? 'Configure the source, ingress and variables on the right. The first revision is created on deploy.'
                : 'Each app runs real containers in its environment network. Deploying creates a revision; rollback, scale and logs act on Docker directly.'}
            </EmptyState>
          )}
        </main>
      )}

      {(selected || creating) && (
        <SidePanel id="container-apps.main" side="right" defaultWidth={400} className="flex flex-col border-l border-line bg-surface">
          <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-2" role="tablist">
            <button role="tab" aria-selected={panel === 'deploy'} className={cx('btn btn-ghost h-7 flex-1 justify-center', panel === 'deploy' && 'bg-raised text-fg')} onClick={() => go({ panel: 'deploy' }, true)}>
              {creating ? <Rocket size={12} /> : <SlidersHorizontal size={12} />} {creating ? 'Deploy' : 'Configuration & deploy'}
            </button>
            <button
              role="tab"
              aria-selected={panel === 'logs'}
              disabled={creating}
              className={cx('btn btn-ghost h-7 flex-1 justify-center', panel === 'logs' && 'bg-raised text-fg')}
              onClick={() => go({ panel: 'logs' }, true)}
            >
              <ScrollText size={12} /> Live console
            </button>
          </div>
          {panel === 'logs' && app ? (
            <LiveLogs replicas={app.containers} replica={params.replica ?? null} onReplica={(replica) => go({ replica }, true)} />
          ) : creating || app ? (
            <DeployWorkbench
              key={creating ? `new-${environment}` : `${app!.name}:${base?.from ?? ''}`}
              app={creating ? null : app!}
              base={creating ? null : base}
              environments={overview.data?.environments ?? []}
              defaultEnvironment={environment}
              maxReplicas={maxReplicas}
              deployLines={creating ? [] : deployLines[app!.name] ?? []}
              onDeployed={(name) => {
                setEditFrom(null)
                void client.invalidateQueries({ queryKey: ['aca'] })
                if (creating) go({ new: null, app: name, panel: 'deploy' })
              }}
            />
          ) : (
            <p className="p-3 text-[11px] text-faint">Loading…</p>
          )}
        </SidePanel>
      )}

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/container-apps"
        title="Container Apps"
        fields={{
          upstreamHost: { label: 'Upstream host', hint: 'Where the replicas’ published ports are reachable from the backend (127.0.0.1, or host.docker.internal when the backend runs in Docker).' },
          ingressPortStart: { label: 'First ingress port', hint: 'Apps with external ingress and no host port get the first free port from here.' },
          maxReplicas: { label: 'Max replicas per app' },
          startTimeoutMs: { label: 'Start timeout (ms)', hint: 'How long every replica of a revision may take to be running.' },
          vaultUrl: { label: 'Key Vault URL', hint: 'Resolves secret references when a revision starts.' },
        }}
      />
    </div>
  )
}
