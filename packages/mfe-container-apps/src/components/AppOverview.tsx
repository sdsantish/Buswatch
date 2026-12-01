import { useEffect, useState } from 'react'
import { Boxes, ExternalLink, Hammer, History, Layers, Lock, Power, RotateCcw, ScrollText, Trash2, Undo2 } from 'lucide-react'
import { copyText, formatDateTime, formatRelative, toast, useNow } from '@buswatch/shared-sdk'
import { ConfirmDialog, EmptyState, ErrorBanner, Pill, cx } from '@buswatch/shared-sdk/ui'
import { STATUS_LABEL, acaApi, shortRevision, type AppDetail, type AppStatus, type Revision } from '../api'

const STATUS_TONE: Record<AppStatus, 'ok' | 'warn' | 'act' | 'danger' | 'neutral'> = {
  running: 'ok',
  degraded: 'warn',
  'scaled-to-0': 'neutral',
  provisioning: 'act',
  failed: 'danger',
}

export type OverviewTab = 'revisions' | 'scale'

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0 rounded border border-line bg-surface px-3 py-2" title={hint}>
      <div className="label">{label}</div>
      <div className="mt-0.5 truncate font-mono text-[13px] text-fg">{value}</div>
    </div>
  )
}

export function AppOverview({
  app,
  error,
  tab,
  maxReplicas,
  selectedReplica,
  onTab,
  onEditRevision,
  onLogs,
  onDeleted,
  onChanged,
}: {
  app?: AppDetail
  error?: string
  tab: OverviewTab
  maxReplicas: number
  selectedReplica: string | null
  onTab: (tab: OverviewTab) => void
  /** Prefill the workbench with a revision's template (new revision based on it). */
  onEditRevision: (revision: Revision) => void
  onLogs: (replica: string) => void
  onDeleted: () => void
  onChanged: () => void
}) {
  const now = useNow(5000)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'delete' | 'stop' | null>(null)
  const [target, setTarget] = useState(app?.replicas.desired ?? 1)
  useEffect(() => setTarget(app?.replicas.desired ?? 1), [app?.name, app?.replicas.desired])

  if (error) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center bg-base p-6">
        <ErrorBanner>{error}</ErrorBanner>
      </main>
    )
  }
  if (!app) {
    return (
      <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
        <p className="text-[11px] text-faint">Loading…</p>
      </main>
    )
  }

  const run = async (key: string, task: () => Promise<unknown>, success: string) => {
    setBusy(key)
    try {
      await task()
      toast.success(success)
      onChanged()
      return true
    } catch (failure) {
      toast.error((failure as Error).message)
      return false
    } finally {
      setBusy(null)
    }
  }

  const activeRevision = app.revisions.find((revision) => revision.active)
  const active = app.containers.filter((replica) => replica.revision === app.activeRevision)
  const others = app.containers.filter((replica) => replica.revision !== app.activeRevision)
  const provisioning = app.status === 'provisioning'

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-base">
      <header className="space-y-3 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <Boxes size={15} className="text-faint" />
          <h2 className="truncate text-[14px] font-medium text-fg">{app.name}</h2>
          <Pill tone={STATUS_TONE[app.status]}>{STATUS_LABEL[app.status]}</Pill>
          <span className="font-mono text-[11px] text-faint">{app.environment}</span>
          <span className="flex-1" />
          {activeRevision?.template.source === 'project' && (
            <button
              className="btn h-7 px-2"
              disabled={busy !== null || provisioning}
              onClick={() => void run('rebuild', () => acaApi.createRevision(app.name, activeRevision.template), `Rebuilding ${app.name} from ${activeRevision.template.project?.path}`)}
              title={`Runs the pre-build (${activeRevision.template.project?.prebuild || 'none'}), docker build and deploys a new revision with the same configuration`}
            >
              <Hammer size={12} /> Rebuild &amp; deploy
            </button>
          )}
          <button className="btn h-7 px-2" disabled={busy !== null || provisioning || app.replicas.running === 0} onClick={() => void run('restart', () => acaApi.restart(app.name), `${app.name} restarted`)} title="docker restart every replica of the active revision">
            <RotateCcw size={12} className={cx(busy === 'restart' && 'animate-spin')} /> Restart
          </button>
          <button className="btn h-7 px-2" disabled={busy !== null || provisioning || app.replicas.desired === 0} onClick={() => setConfirm('stop')} title="Scale to 0: removes the replicas and keeps the definition">
            <Power size={12} /> Scale to 0
          </button>
          <button className="icon-btn h-7 w-7" disabled={busy !== null} onClick={() => setConfirm('delete')} title="Delete app" aria-label={`Delete ${app.name}`}>
            <Trash2 size={13} />
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          {app.ingress ? (
            app.ingress.external && app.ingress.url ? (
              <a className="flex items-center gap-1 font-mono text-[#93C5FD] hover:underline" href={app.ingress.url} target="_blank" rel="noreferrer" title={`External ingress → target port ${app.ingress.targetPort}`}>
                {app.ingress.url} <ExternalLink size={11} />
              </a>
            ) : (
              <button className="flex items-center gap-1 font-mono text-muted hover:text-fg" onClick={() => void copyText(app.ingress!.url!, 'Internal URL copied')} title="Reachable only inside the environment network">
                <Lock size={11} /> Internal only · {app.ingress.url}
              </button>
            )
          ) : (
            <span className="text-faint">Ingress disabled</span>
          )}
          {app.ingress?.external && app.ingress.listening === false && <Pill tone="danger" title={app.ingress.lastError}>ingress not listening</Pill>}
        </div>

        <div className="grid grid-cols-5 gap-2">
          <Kpi label="Active revision" value={shortRevision(app.activeRevision)} hint={app.activeRevision} />
          <Kpi label="Replicas" value={`${app.replicas.running}/${app.replicas.desired}`} />
          <Kpi label="CPU" value={`${app.totals.cpuPercent.toFixed(2)} %`} hint="Sum of the active replicas (docker stats)" />
          <Kpi label="Memory" value={`${app.totals.memoryMb.toFixed(1)} MB`} hint="Sum of the active replicas (docker stats)" />
          <Kpi label="Requests" value={app.ingress?.external ? `${app.ingress.requests ?? 0}` : '—'} hint={app.ingress?.external ? `Through the ingress since the backend started · ${app.ingress.errors ?? 0} errors` : 'Only counted for external ingress'} />
        </div>
        {app.latestRevision?.status === 'failed' && (
          <ErrorBanner>
            {shortRevision(app.latestRevision.name)} failed: {app.latestRevision.error}
          </ErrorBanner>
        )}
      </header>

      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-line px-3" role="tablist">
        {(
          [
            ['revisions', 'Revision management', History],
            ['scale', 'Scale & containers', Layers],
          ] as const
        ).map(([id, label, Icon]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={cx('btn btn-ghost h-7 px-2', tab === id && 'bg-raised text-fg')} onClick={() => onTab(id)}>
            <Icon size={12} /> {label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === 'revisions' ? (
          <table className="w-full table-fixed text-left text-[11px]">
            <thead className="text-faint">
              <tr className="border-b border-line">
                <th className="w-[90px] py-1.5 font-normal">Revision</th>
                <th className="py-1.5 font-normal">Image</th>
                <th className="w-[96px] py-1.5 font-normal">Status</th>
                <th className="w-[130px] py-1.5 font-normal">Created</th>
                <th className="w-[64px] py-1.5 font-normal">Replicas</th>
                <th className="w-[170px] py-1.5 font-normal" />
              </tr>
            </thead>
            <tbody>
              {app.revisions.map((revision) => (
                <tr key={revision.name} className="group border-b border-line align-middle hover:bg-surface">
                  <td className="py-1.5 font-mono text-fg" title={revision.name}>{shortRevision(revision.name)}</td>
                  <td className="truncate py-1.5 font-mono text-muted" title={revision.template.source === 'project' ? `${revision.image ?? ''} ← ${revision.template.project?.path} (${revision.template.project?.dockerfile})` : revision.template.source === 'dockerfile' ? `${revision.image ?? ''} ← ${revision.template.dockerfile}` : revision.image ?? revision.template.image}>
                    {revision.image ?? revision.template.image ?? revision.template.dockerfile ?? revision.template.project?.path}
                  </td>
                  <td className="py-1.5">
                    {revision.active ? (
                      <Pill tone="ok">Active</Pill>
                    ) : revision.status === 'failed' ? (
                      <Pill tone="danger" title={revision.error}>Failed</Pill>
                    ) : revision.status === 'provisioning' ? (
                      <Pill tone="act">Provisioning</Pill>
                    ) : (
                      <Pill quiet>Inactive</Pill>
                    )}
                  </td>
                  <td className="py-1.5 text-muted" title={formatDateTime(revision.createdAt)}>{formatRelative(revision.createdAt, now)}</td>
                  <td className="py-1.5 font-mono text-muted">{revision.replicas}</td>
                  <td className="py-1.5 text-right">
                    <span className="inline-flex gap-1 opacity-70 group-hover:opacity-100">
                      <button className="btn btn-ghost h-6 px-1.5" onClick={() => onEditRevision(revision)} title="Open this revision's configuration in the workbench to deploy a new one from it">
                        Edit as new
                      </button>
                      {!revision.active && revision.status !== 'provisioning' && revision.image && (
                        <button
                          className="btn h-6 px-1.5"
                          disabled={busy !== null || provisioning}
                          onClick={() => void run(revision.name, () => acaApi.activate(app.name, revision.name), `Rolling back to ${shortRevision(revision.name)}`)}
                        >
                          <Undo2 size={11} /> {revision.status === 'failed' ? 'Retry' : 'Activate'}
                        </button>
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="space-y-4">
            <section className="rounded border border-line bg-surface p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="label">Replicas of {shortRevision(app.activeRevision)}</span>
                <span className="font-mono text-[11px] text-faint">0 – {maxReplicas}</span>
              </div>
              <div className="flex items-center gap-3">
                <input type="range" min={0} max={maxReplicas} value={target} onChange={(event) => setTarget(Number(event.target.value))} className="flex-1 accent-[#3B82F6]" aria-label="Desired replicas" />
                <input type="number" min={0} max={maxReplicas} value={target} onChange={(event) => setTarget(Math.max(0, Math.min(maxReplicas, Number(event.target.value) || 0)))} className="input h-8 w-[64px] font-mono" aria-label="Desired replicas (number)" />
                <button
                  className="btn btn-primary h-8"
                  disabled={busy !== null || provisioning || target === app.replicas.desired || !app.activeRevision}
                  onClick={() => void run('scale', () => acaApi.scale(app.name, target), target === 0 ? `${app.name} scaled to 0` : `${app.name} scaled to ${target}`)}
                >
                  {busy === 'scale' ? 'Applying…' : 'Apply scale'}
                </button>
              </div>
              <p className="mt-2 text-[10px] text-faint">0 removes every replica and keeps the app, its revisions and its ingress port. Each replica is a real container in {app.environment}.</p>
            </section>

            <section>
              <div className="label mb-1.5">Containers</div>
              {app.containers.length === 0 ? (
                <EmptyState icon={<Layers size={18} />} title="No replicas">
                  {app.replicas.desired === 0 ? 'Scaled to 0. Apply a scale above 0 to start replicas.' : 'Replicas appear here as soon as Docker creates them.'}
                </EmptyState>
              ) : (
                <table className="w-full table-fixed text-left text-[11px]">
                  <thead className="text-faint">
                    <tr className="border-b border-line">
                      <th className="py-1.5 font-normal">Replica</th>
                      <th className="w-[96px] py-1.5 font-normal">Container</th>
                      <th className="w-[110px] py-1.5 font-normal">IP</th>
                      <th className="w-[96px] py-1.5 font-normal">State</th>
                      <th className="w-[84px] py-1.5 font-normal">Uptime</th>
                      <th className="w-[64px] py-1.5 font-normal">CPU</th>
                      <th className="w-[72px] py-1.5 font-normal">Memory</th>
                      <th className="w-[56px] py-1.5 font-normal" />
                    </tr>
                  </thead>
                  <tbody>
                    {[...active, ...others].map((replica) => (
                      <tr key={replica.id} className={cx('border-b border-line hover:bg-surface', selectedReplica === replica.name && 'bg-surface', replica.revision !== app.activeRevision && 'opacity-60')}>
                        <td className="truncate py-1.5 font-mono text-fg" title={replica.name}>{replica.name}</td>
                        <td className="py-1.5 font-mono text-muted">{replica.id}</td>
                        <td className="py-1.5 font-mono text-muted">{replica.ip ?? '—'}</td>
                        <td className={cx('py-1.5', replica.state === 'running' && !replica.restartCount ? 'text-ok' : replica.state === 'running' ? 'text-warn' : 'text-[#FCA5A5]')} title={replica.error ?? (replica.restartCount ? `Docker restarted it ${replica.restartCount} time(s)` : undefined)}>
                          {replica.status}
                          {replica.restartCount ? ` · ${replica.restartCount}↻` : ''}
                        </td>
                        <td className="py-1.5 text-muted">{replica.startedAt ? formatRelative(replica.startedAt, now).replace(' ago', '') : '—'}</td>
                        <td className="py-1.5 font-mono text-muted">{replica.stats ? `${replica.stats.cpuPercent.toFixed(2)}%` : '—'}</td>
                        <td className="py-1.5 font-mono text-muted">{replica.stats ? `${replica.stats.memoryMb.toFixed(1)} MB` : '—'}</td>
                        <td className="py-1.5 text-right">
                          <button className="icon-btn h-6 w-6" onClick={() => onLogs(replica.name)} title="Live logs" aria-label={`Logs of ${replica.name}`}>
                            <ScrollText size={12} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'delete' ? 'Delete Container App' : 'Scale to 0'}
        confirmLabel={confirm === 'delete' ? 'Delete' : 'Scale to 0'}
        busy={busy !== null}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const ok =
            confirm === 'delete'
              ? await run('delete', () => acaApi.remove(app.name), `${app.name} deleted`)
              : await run('scale', () => acaApi.scale(app.name, 0), `${app.name} scaled to 0`)
          setConfirm(null)
          if (ok && confirm === 'delete') onDeleted()
        }}
      >
        {confirm === 'delete'
          ? `Delete ${app.name}? Its replicas are removed, its ${app.revisions.length} revision(s) are forgotten, and the images Buswatch built for it are deleted. Pulled images stay in Docker.`
          : `Remove every replica of ${app.name}? The app, its revisions and its ingress port are kept.`}
      </ConfirmDialog>
    </main>
  )
}
