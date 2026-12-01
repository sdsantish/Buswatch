import { ArrowRight, Copy } from 'lucide-react'
import { CATEGORIES, REMOTES, copyText, devCommand, type RemoteDefinition, type RemoteId } from '@buswatch/shared-sdk'
import { cx, Pill } from '@buswatch/shared-sdk/ui'
import { FEDERATED, type EntrySource, type RemoteHealth } from '../remotes'
import { RemoteIcon } from '../icons'
import { shortcutFor } from './ActivityBar'

export function Home({
  health,
  entries,
  onOpen,
}: {
  health: Record<RemoteId, RemoteHealth>
  entries: Record<RemoteId, { url: string; source: EntrySource }>
  onOpen: (remote: RemoteDefinition) => void
}) {
  const online = REMOTES.filter((remote) => health[remote.id].status === 'up')
  const offline = REMOTES.filter((remote) => health[remote.id].status === 'down')
  const focusCommand = `pnpm dev:focus ${online.map((remote) => remote.id).join(' ') || 'service-bus'}`

  return (
    <main className="min-w-0 flex-1 overflow-y-auto bg-base">
      <div className="mx-auto max-w-[920px] px-8 py-10">
        <div className="label">Buswatch · azure-local</div>
        <div className="mt-2 flex items-end justify-between gap-6">
          <div>
            <h1 className="text-xl font-semibold">Modules</h1>
            <p className="mt-1 text-xs text-faint">
              Each module is an independent package. With pnpm dev they are bundled into this shell; with pnpm dev:federated each one runs as its own remote and its status comes from probing its remoteEntry.js.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 font-mono text-xs">
            <Pill tone="ok">{online.length} online</Pill>
            <Pill tone={offline.length ? 'warn' : 'neutral'}>{offline.length} offline</Pill>
          </div>
        </div>

        {CATEGORIES.map((category) => (
          <section key={category.id} className="mt-7">
            <h2 className="label mb-2">{category.title}</h2>
            <div className="grid grid-cols-3 gap-2">
              {REMOTES.filter((remote) => remote.category === category.id).map((remote) => {
                const state = health[remote.id]
                const entry = entries[remote.id]
                return (
                  <div
                    key={remote.id}
                    className="group flex flex-col rounded-md border border-line bg-surface p-3 transition-colors hover:border-line-strong"
                  >
                    <div className="flex items-start gap-2.5">
                      <div className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-md border', state.status === 'up' ? 'border-ok-line bg-ok-soft text-ok' : 'border-line bg-raised text-faint')}>
                        <RemoteIcon icon={remote.icon} size={15} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-medium">{remote.title}</span>
                          <span className="kbd">{shortcutFor(remote.id)}</span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-faint">{remote.description}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center gap-1.5 font-mono text-[10px] text-ghost" title={entry.url}>
                      <span
                        className={cx(
                          'h-1.5 w-1.5 shrink-0 rounded-full',
                          state.status === 'up' ? 'bg-ok' : state.status === 'down' ? 'bg-warn' : 'animate-pulse bg-ghost',
                        )}
                      />
                      <span className={cx(state.status === 'up' && 'text-ok', state.status === 'down' && 'text-warn')}>
                        {state.bundled ? 'bundled' : state.status === 'up' ? `${state.latencyMs} ms` : state.status === 'down' ? 'offline' : 'checking'}
                      </span>
                      <span className="truncate">· {entry.source === 'bundled' ? remote.packageName : entry.source === 'default' ? `:${remote.port}` : new URL(entry.url).host || entry.url}</span>
                    </div>
                    <div className="mt-2.5 flex gap-1.5">
                      <button className="btn h-6 flex-1" onClick={() => onOpen(remote)}>
                        Open <ArrowRight size={11} />
                      </button>
                      {state.status === 'down' && (
                        <button className="btn btn-ghost h-6 px-1.5" onClick={() => void copyText(devCommand(remote), 'Start command copied')} title={devCommand(remote)}>
                          <Copy size={11} /> Start cmd
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}

        {FEDERATED && (
        <section className="mt-8 rounded-md border border-line bg-surface p-4">
          <h2 className="label">Focus mode</h2>
          <p className="mt-1 text-xs text-faint">Run the shell, the API and only the modules you are working on. Everything else shows as offline.</p>
          <div className="mt-2 flex items-center gap-2 rounded border border-line bg-base py-1.5 pl-3 pr-1.5">
            <span className="text-ghost">$</span>
            <code className="min-w-0 flex-1 truncate font-mono text-xs">{focusCommand}</code>
            <button className="icon-btn h-6 w-6" onClick={() => void copyText(focusCommand, 'Command copied')} aria-label="Copy focus command">
              <Copy size={12} />
            </button>
          </div>
        </section>
        )}
      </div>
    </main>
  )
}
