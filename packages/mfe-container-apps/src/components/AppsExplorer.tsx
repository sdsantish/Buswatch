import { useState, type FormEvent } from 'react'
import { Boxes, Network, Plus, RefreshCw, Rocket, Search, Settings2, Trash2, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, ErrorBanner, Highlight, Pill, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { APP_NAME, STATUS_LABEL, acaApi, shortRevision, type AppStatus, type AppSummary, type Environment } from '../api'

const DOT: Record<AppStatus, string> = {
  running: 'bg-ok',
  degraded: 'bg-warn',
  'scaled-to-0': 'bg-ghost',
  provisioning: 'bg-act animate-pulse',
  failed: 'bg-danger',
}

export function AppsExplorer({
  environments,
  apps,
  environment,
  selected,
  error,
  fetching,
  onEnvironment,
  onSelect,
  onDeploy,
  onChanged,
  onRefresh,
  onOpenSettings,
}: {
  environments: Environment[]
  apps: AppSummary[]
  /** null = All Environments */
  environment: string | null
  selected: string | null
  error?: string
  fetching: boolean
  onEnvironment: (name: string | null) => void
  onSelect: (name: string) => void
  onDeploy: () => void
  onChanged: () => void
  onRefresh: () => void
  onOpenSettings: () => void
}) {
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [toDelete, setToDelete] = useState<string | null>(null)
  const needle = query.trim().toLowerCase()
  const visible = apps.filter((app) => (!environment || app.environment === environment) && (!needle || app.name.includes(needle) || app.image?.toLowerCase().includes(needle)))
  const nameError = name && !APP_NAME.test(name) ? 'Lowercase letters, digits and "-", 2-32 characters' : null

  const createEnvironment = async (event: FormEvent) => {
    event.preventDefault()
    if (!name || nameError) return
    setBusy(true)
    try {
      await acaApi.createEnvironment(name)
      toast.success(`Environment ${name} created`, { description: `Docker network buswatch-aca-${name}` })
      onEnvironment(name)
      setCreating(false)
      setName('')
      onChanged()
    } catch (failure) {
      toast.error((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const deleteEnvironment = async () => {
    if (!toDelete) return
    setBusy(true)
    try {
      await acaApi.deleteEnvironment(toDelete)
      toast.success(`Environment ${toDelete} deleted`)
      if (environment === toDelete) onEnvironment(null)
      setToDelete(null)
      onChanged()
    } catch (failure) {
      toast.error((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const current = environments.find((item) => item.name === environment)

  return (
    <SidePanel id="container-apps.AppsExplorer" side="left" defaultWidth={280} className="flex flex-col border-r border-line bg-surface">
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex items-center justify-between">
          <span className="label">Environment</span>
          <span className="flex items-center gap-0.5">
            <button className="icon-btn h-6 w-6" onClick={onRefresh} title="Refresh" aria-label="Refresh">
              <RefreshCw size={12} className={cx(fetching && 'animate-spin')} />
            </button>
            <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Container Apps settings (applied without restart)" aria-label="Container Apps settings">
              <Settings2 size={12} />
            </button>
          </span>
        </div>
        <div className="flex items-center gap-1">
          <select className="input h-8 flex-1" value={environment ?? ''} onChange={(event) => onEnvironment(event.target.value || null)} aria-label="Container App Environment">
            <option value="">All Environments</option>
            {environments.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name} ({item.apps})
              </option>
            ))}
          </select>
          <button className="icon-btn h-8 w-8" onClick={() => setCreating((open) => !open)} title="New Environment" aria-label="New Environment">
            <Plus size={14} />
          </button>
        </div>
        {current && (
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-faint">
            <Network size={10} />
            <span className="min-w-0 flex-1 truncate" title="Docker bridge network: apps resolve each other by name">{current.network}</span>
            <button className="icon-btn h-5 w-5" onClick={() => setToDelete(current.name)} title="Delete environment" aria-label={`Delete ${current.name}`}>
              <Trash2 size={10} />
            </button>
          </div>
        )}
        {creating && (
          <form className="space-y-1.5 rounded border border-line bg-base p-2" onSubmit={(event) => void createEnvironment(event)} onKeyDown={(event) => event.key === 'Escape' && setCreating(false)}>
            <div className="flex items-center justify-between text-[11px] font-medium text-fg">
              New Environment
              <button type="button" className="icon-btn h-5 w-5" onClick={() => setCreating(false)} aria-label="Cancel">
                <X size={11} />
              </button>
            </div>
            <input className="input h-7 font-mono" placeholder="local-env" value={name} onChange={(event) => setName(event.target.value.toLowerCase())} autoFocus spellCheck={false} />
            <p className="text-[10px] text-faint">Creates the Docker network buswatch-aca-{name || '<name>'}.</p>
            {nameError && <p className="text-[10px] text-[#FCA5A5]">{nameError}</p>}
            <div className="flex justify-end">
              <button type="submit" className="btn btn-primary h-6 px-2" disabled={busy || !name || Boolean(nameError)}>Create</button>
            </div>
          </form>
        )}
      </div>

      <div className="space-y-2 border-b border-line p-3">
        <button className="btn btn-primary h-8 w-full justify-center" onClick={onDeploy} disabled={!environments.length} title={environments.length ? undefined : 'Create an environment first'}>
          <Rocket size={13} /> Deploy Container App
        </button>
        <div className="relative">
          <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint" />
          <input className="input h-7 pl-7" placeholder="Filter apps or images" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {error && <ErrorBanner>{error}</ErrorBanner>}
        {!error && environments.length === 0 && <p className="px-2 py-3 text-[11px] text-faint">No environments yet. Create one with + to get an isolated network for your apps.</p>}
        {!error && environments.length > 0 && visible.length === 0 && (
          <p className="px-2 py-3 text-[11px] text-faint">{apps.length ? 'No apps match.' : 'No Container Apps. Deploy one from an image or a local Dockerfile.'}</p>
        )}
        {visible.map((app) => (
          <button
            key={app.name}
            className={cx('mb-0.5 flex w-full flex-col gap-1 rounded px-2 py-1.5 text-left hover:bg-raised', selected === app.name && 'bg-raised')}
            onClick={() => onSelect(app.name)}
          >
            <span className="flex w-full items-center gap-2">
              <span className={cx('h-2 w-2 shrink-0 rounded-full', DOT[app.status])} title={STATUS_LABEL[app.status]} />
              <Boxes size={12} className="shrink-0 text-faint" />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">
                <Highlight text={app.name} query={needle} />
              </span>
              <Pill quiet={app.replicas.desired === 0} tone={app.replicas.running === app.replicas.desired ? 'ok' : 'warn'}>
                {app.replicas.running}/{app.replicas.desired}
              </Pill>
            </span>
            <span className="flex w-full items-center gap-1.5 pl-[30px] text-[10px]">
              <span className="text-muted">{STATUS_LABEL[app.status]}</span>
              <span className="font-mono text-faint">{app.provisioning ? shortRevision(app.provisioning.revision) : shortRevision(app.activeRevision)}</span>
              {!environment && <span className="ml-auto truncate font-mono text-ghost">{app.environment}</span>}
            </span>
          </button>
        ))}
      </div>

      <ConfirmDialog open={toDelete !== null} title="Delete environment" confirmLabel="Delete" busy={busy} onCancel={() => setToDelete(null)} onConfirm={() => void deleteEnvironment()}>
        Delete {toDelete} and its Docker network? Environments with apps can't be deleted.
      </ConfirmDialog>
    </SidePanel>
  )
}
