import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, type ErrorInfo, type ReactNode } from 'react'
import { Bug, Copy, PlugZap, RefreshCw, RotateCcw, Save } from 'lucide-react'
import { copyText, devCommand, type BuswatchRemoteProps, type RemoteDefinition } from '@buswatch/shared-sdk'
import { cx } from '@buswatch/shared-sdk/ui'
import { loadRemoteApp, type EntrySource, type RemoteHealth } from '../remotes'
import { RemoteIcon } from '../icons'

type Failure = { kind: 'load' | 'render'; error: Error }

class RemoteErrorBoundary extends Component<{ onError: (failure: Failure) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Los fallos de carga del remoteEntry llegan aquí como error del componente lazy.
    const kind = /remote|federation|fetch|import|load|RUNTIME-0/i.test(`${error.message} ${error.name}`) ? 'load' : 'render'
    console.error(`[shell] remote ${kind} failure`, error, info.componentStack)
    this.props.onError({ kind, error })
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

/**
 * Monta un remote con aislamiento: si no responde o se rompe, el shell sigue vivo y muestra la
 * tarjeta de diagnóstico. Si el remote estaba apagado y vuelve (health = up), reintenta solo.
 */
export function RemoteHost({
  remote,
  entry,
  entrySource,
  health,
  props,
  onRetry,
  onSaveEntry,
}: {
  remote: RemoteDefinition
  entry: string
  entrySource: EntrySource
  health: RemoteHealth
  props: BuswatchRemoteProps
  /** Re-sondea y re-registra el remote (limpia la caché de carga). Devuelve el nuevo estado. */
  onRetry: () => Promise<RemoteHealth | undefined>
  onSaveEntry: (url: string | null) => void
}) {
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [retrying, setRetrying] = useState(false)

  const RemoteApp = useMemo(
    () => lazy(async () => ({ default: await loadRemoteApp(remote) })),
    // attempt fuerza una carga nueva tras re-registrar el remote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [remote.id, entry, attempt],
  )

  const retry = async () => {
    setRetrying(true)
    try {
      const next = await onRetry()
      if (next?.status !== 'down') {
        setFailure(null)
        setAttempt((value) => value + 1)
      }
    } finally {
      setRetrying(false)
    }
  }

  // Remote que vuelve a estar en línea después de un fallo de carga: reintento automático.
  const previous = useRef(health.status)
  useEffect(() => {
    if (previous.current === 'down' && health.status === 'up' && failure?.kind !== 'render') {
      setFailure(null)
      setAttempt((value) => value + 1)
    }
    previous.current = health.status
  }, [health.status, failure])

  const offline = health.status === 'down' || failure?.kind === 'load'
  if (offline || failure) {
    return (
      <FailureCard
        remote={remote}
        entry={entry}
        entrySource={entrySource}
        health={health}
        failure={failure}
        offline={offline}
        retrying={retrying}
        onRetry={() => void retry()}
        onSaveEntry={onSaveEntry}
      />
    )
  }

  return (
    <RemoteErrorBoundary key={`${remote.id}:${entry}:${attempt}`} onError={setFailure}>
      <Suspense fallback={<Loading remote={remote} />}>
        <RemoteApp {...props} />
      </Suspense>
    </RemoteErrorBoundary>
  )
}

function Loading({ remote }: { remote: RemoteDefinition }) {
  return (
    <div className="flex flex-1 items-center justify-center gap-2 text-xs text-faint">
      <RefreshCw size={13} className="animate-spin" />
      Loading <span className="font-mono text-muted">{remote.packageName}</span>…
    </div>
  )
}

function FailureCard({
  remote,
  entry,
  entrySource,
  health,
  failure,
  offline,
  retrying,
  onRetry,
  onSaveEntry,
}: {
  remote: RemoteDefinition
  entry: string
  entrySource: EntrySource
  health: RemoteHealth
  failure: Failure | null
  offline: boolean
  retrying: boolean
  onRetry: () => void
  onSaveEntry: (url: string | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(entry)
  const command = devCommand(remote)
  const valid = (() => {
    try {
      new URL(draft, window.location.href)
      return /remoteEntry\.js(\?.*)?$/.test(draft)
    } catch {
      return false
    }
  })()

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto bg-base p-8">
      <div className="w-[560px] animate-pop-in rounded-lg border border-line bg-surface">
        <div className="flex items-start gap-3 border-b border-line p-5">
          <div className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-md border', offline ? 'border-warn-line bg-warn-soft text-warn' : 'border-danger-line bg-danger-soft text-danger')}>
            {offline ? <PlugZap size={18} /> : <Bug size={18} />}
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-semibold">
              {offline ? (
                <>
                  Module <span className="font-mono">{remote.packageName}</span> offline (port {remote.port})
                </>
              ) : (
                <>
                  <span className="font-mono">{remote.packageName}</span> crashed while rendering
                </>
              )}
            </h1>
            <p className="mt-1 text-xs text-faint">
              {offline
                ? health.status === 'down'
                  ? `${remote.title} isn’t answering at its remoteEntry (${health.error ?? 'unreachable'}). The rest of Buswatch keeps working.`
                  : `The remoteEntry answered but the module failed to load: ${failure?.error.message}`
                : 'The error was contained to this module. Fix it and retry; the shell keeps running.'}
            </p>
          </div>
        </div>

        <div className="space-y-4 p-5">
          {offline && (
            <div>
              <div className="label mb-1.5">Start it</div>
              <div className="flex items-center gap-2 rounded border border-line bg-base py-1.5 pl-3 pr-1.5">
                <span className="text-ghost">$</span>
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-fg">{command}</code>
                <button className="icon-btn h-6 w-6" onClick={() => void copyText(command, 'Command copied')} aria-label="Copy command">
                  <Copy size={12} />
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-ghost">
                Or work on it in focus mode with the shell: <span className="font-mono text-faint">pnpm dev:focus {remote.id}</span>
              </p>
            </div>
          )}

          {!offline && failure && (
            <pre className="max-h-40 overflow-auto rounded border border-danger-line bg-base p-3 font-mono text-[11px] leading-4 text-[#FCA5A5]">
              {failure.error.stack ?? failure.error.message}
            </pre>
          )}

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="label">Remote entry</span>
              <span className="text-2xs text-ghost">
                {entrySource === 'override' ? 'custom URL (saved in workspace)' : entrySource === 'config' ? 'from remotes.config.json' : 'default dev port'}
              </span>
            </div>
            {editing ? (
              <form
                className="flex items-center gap-1.5"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!valid) return
                  onSaveEntry(draft)
                  setEditing(false)
                }}
              >
                <input
                  autoFocus
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => event.key === 'Escape' && setEditing(false)}
                  className={cx('input font-mono', !valid && 'border-danger-line')}
                  spellCheck={false}
                />
                <button className="btn btn-primary" type="submit" disabled={!valid}>
                  <Save size={12} /> Save
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <code className="min-w-0 flex-1 truncate rounded border border-line bg-base px-2 py-1.5 font-mono text-[11px] text-muted" title={entry}>
                  {entry}
                </code>
                <button className="btn btn-ghost" onClick={() => { setDraft(entry); setEditing(true) }}>Change</button>
                {entrySource === 'override' && (
                  <button className="btn btn-ghost" onClick={() => onSaveEntry(null)} title="Back to the default URL">
                    <RotateCcw size={12} /> Reset
                  </button>
                )}
              </div>
            )}
            {editing && !valid && <p className="mt-1 text-[10px] text-[#FCA5A5]">Must be a URL ending in remoteEntry.js</p>}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-line px-5 py-3">
          <span className="flex items-center gap-2 text-2xs text-faint">
            <RemoteIcon icon={remote.icon} size={13} />
            {health.checkedAt ? `Last checked ${new Date(health.checkedAt).toLocaleTimeString()}` : 'Checking…'} · auto-checks every 10 s
          </span>
          <button className="btn btn-primary" onClick={onRetry} disabled={retrying}>
            <RefreshCw size={12} className={cx(retrying && 'animate-spin')} /> {retrying ? 'Connecting…' : 'Retry connection'}
          </button>
        </div>
      </div>
    </div>
  )
}
