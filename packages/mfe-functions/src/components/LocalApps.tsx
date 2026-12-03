import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Braces, Copy, Eraser, FolderOpen, Hammer, Play, Plus, RotateCcw, ScrollText, Search, Square, Trash2, X } from 'lucide-react'
import { copyText, formatRelative, toast, useNow } from '@buswatch/shared-sdk'
import { ConfirmDialog, EmptyState, Highlight, Pill, cx } from '@buswatch/shared-sdk/ui'
import { EnvDialog } from './EnvDialog'
import { LOCAL_PREFIX, RUNTIME_LABEL, STATUS_TONE, localAppsApi, type LocalApp, type LocalRuntime } from '../api'

const BUSY = new Set(['building', 'starting', 'running'])

async function act(label: string, task: () => Promise<unknown>) {
  try {
    await task()
  } catch (failure) {
    toast.error(`Could not ${label}`, { description: failure instanceof Error ? failure.message : String(failure) })
  }
}

/** Acciones de una app local (fila del panel izquierdo y cabecera del detalle). */
export function LocalAppActions({ app, compact = false }: { app: LocalApp; compact?: boolean }) {
  const active = BUSY.has(app.status)
  const button = compact ? 'icon-btn h-6 w-6' : 'btn h-7 px-2'
  const [envOpen, setEnvOpen] = useState(false)
  const overrides = Object.keys(app.env).length
  return (
    <span className="flex shrink-0 items-center gap-1">
      <button className={button} onClick={() => setEnvOpen(true)} title="Environment variables (local.settings.json, overrides, Key Vault references)" aria-label={`Environment variables of ${app.name}`}>
        <Braces size={12} />
        {!compact && (overrides ? `Variables · ${overrides}` : 'Variables')}
      </button>
      {envOpen && <EnvDialog app={app} onClose={() => setEnvOpen(false)} />}
      {!active && (
        <button className={cx(button, !compact && 'btn-primary')} onClick={() => void act('start', () => localAppsApi.start(app.id))} title="Start (builds only if there is no build yet)" aria-label={`Start ${app.name}`}>
          <Play size={12} />
          {!compact && 'Start'}
        </button>
      )}
      {!active && app.runtime !== 'other' && (
        <button className={button} onClick={() => void act('build', () => localAppsApi.start(app.id, true))} title={app.runtime === 'java-maven' ? 'Build with Maven, then start' : 'Install / build, then start'} aria-label={`Build and start ${app.name}`}>
          <Hammer size={12} />
          {!compact && 'Build & start'}
        </button>
      )}
      {active && (
        <button className={button} onClick={() => void act('restart', () => localAppsApi.restart(app.id))} title="Restart (no build)" aria-label={`Restart ${app.name}`}>
          <RotateCcw size={12} />
          {!compact && 'Restart'}
        </button>
      )}
      {active && (
        <button className={cx(button, !compact && 'btn-danger')} onClick={() => void act('stop', () => localAppsApi.stop(app.id))} title="Stop (kills the whole process tree)" aria-label={`Stop ${app.name}`}>
          <Square size={12} />
          {!compact && 'Stop'}
        </button>
      )}
    </span>
  )
}

export function LocalAppsSection({ apps, selectedId, onSelect, onCreated }: { apps: LocalApp[]; selectedId: string | null; onSelect: (hostId: string) => void; onCreated: (app: LocalApp) => void }) {
  const [adding, setAdding] = useState(false)
  const [toRemove, setToRemove] = useState<LocalApp | null>(null)

  return (
    <section className="border-b border-line px-2 pb-2">
      <div className="flex items-center justify-between px-1 py-2">
        <span className="flex items-center gap-2">
          <span className="label">Local apps</span>
          <Pill>{apps.length}</Pill>
        </span>
        <button className="icon-btn h-6 w-6" onClick={() => setAdding((value) => !value)} title="Add a Function App by its folder" aria-label="Add local app">
          {adding ? <X size={13} /> : <Plus size={13} />}
        </button>
      </div>
      {adding && (
        <AddLocalApp
          usedPorts={apps.map((app) => app.port)}
          onCancel={() => setAdding(false)}
          onCreated={(app) => {
            setAdding(false)
            onCreated(app)
          }}
        />
      )}
      {apps.length === 0 && !adding && <p className="px-1 pb-1 text-[11px] text-faint">Point Buswatch at a Function App folder and it builds, starts and watches it.</p>}
      {apps.map((app) => {
        const hostId = `${LOCAL_PREFIX}${app.id}`
        const active = hostId === selectedId
        return (
          <div key={app.id} className={cx('group relative mb-0.5 rounded', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}>
            {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
            <div className="relative flex items-center">
              <button onClick={() => onSelect(hostId)} className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 py-1.5 text-left">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Pill tone={STATUS_TONE[app.status]}>{app.status}</Pill>
                  <span className="truncate text-xs font-medium" title={app.path}>{app.name}</span>
                </span>
                <span className="truncate pl-0.5 font-mono text-[10px] text-faint" title={app.path}>
                  :{app.port} · {RUNTIME_LABEL[app.runtime]}
                </span>
              </button>
              {/* Actions float over the row on hover/focus: hidden, they take no width from the name. */}
              <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center gap-1 rounded-r bg-gradient-to-l from-raised from-70% to-transparent pl-6 pr-1 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
                <LocalAppActions app={app} compact />
                <button className="icon-btn h-6 w-6" onClick={() => setToRemove(app)} title="Remove from Buswatch" aria-label={`Remove ${app.name}`}>
                  <Trash2 size={11} />
                </button>
              </span>
            </div>
          </div>
        )
      })}
      <ConfirmDialog
        open={toRemove !== null}
        title="Remove local app"
        confirmLabel="Remove"
        onCancel={() => setToRemove(null)}
        onConfirm={() => {
          const target = toRemove
          setToRemove(null)
          if (target) void act('remove', async () => (await localAppsApi.remove(target.id), toast.info(`${target.name} removed`, { description: 'Stopped if it was running. The project folder is untouched.' })))
        }}
      >
        Stop and remove <span className="text-fg">{toRemove?.name}</span> from Buswatch? Its folder is not touched.
      </ConfirmDialog>
    </section>
  )
}

function AddLocalApp({ usedPorts, onCancel, onCreated }: { usedPorts: number[]; onCancel: () => void; onCreated: (app: LocalApp) => void }) {
  const [path, setPath] = useState('')
  const [detected, setDetected] = useState<{ path: string; runtime: LocalRuntime; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const nextPort = useMemo(() => {
    let port = 7071
    while (usedPorts.includes(port)) port += 1
    return port
  }, [usedPorts])
  const [port, setPort] = useState(String(nextPort))
  const [busy, setBusy] = useState(false)

  // Detecta el tipo de proyecto mientras se escribe la ruta (sin registrarla).
  useEffect(() => {
    setDetected(null)
    setError(null)
    const value = path.trim()
    if (value.length < 3) return
    const timer = window.setTimeout(() => {
      localAppsApi
        .detect(value)
        .then((result) => {
          setDetected(result)
          setName((current) => current || result.name)
        })
        .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
    }, 400)
    return () => window.clearTimeout(timer)
  }, [path])

  const portNumber = Number(port)
  const portError = !Number.isInteger(portNumber) || portNumber < 1024 || portNumber > 65535 ? 'Port 1024–65535' : usedPorts.includes(portNumber) ? 'Port used by another local app' : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!detected || portError) return
    setBusy(true)
    try {
      const app = await localAppsApi.create({ path: detected.path, name: name.trim() || undefined, port: portNumber })
      toast.success(`${app.name} added`, { description: `${RUNTIME_LABEL[app.runtime]} on port ${app.port}. Press Start to build and run it.` })
      onCreated(app)
    } catch (failure) {
      toast.error('Could not add the app', { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mx-1 mb-2 space-y-2 rounded border border-line bg-base p-2.5" onKeyDown={(event) => event.key === 'Escape' && onCancel()}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-fg">
        <FolderOpen size={12} /> Function App folder
      </div>
      <input className="input font-mono text-[11px]" placeholder="C:\repos\my-function-app" value={path} onChange={(event) => setPath(event.target.value)} autoFocus spellCheck={false} />
      {error && <p className="text-[11px] text-[#FCA5A5]">{error}</p>}
      {detected && (
        <p className="text-[11px] text-ok">
          {RUNTIME_LABEL[detected.runtime]} project detected
          {detected.runtime === 'java-maven' && <span className="text-faint"> · builds with Maven, runs target/azure-functions/&lt;app&gt;</span>}
        </p>
      )}
      <div className="flex gap-1.5">
        <input className="input flex-1" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} />
        <input className="input w-[72px] font-mono" value={port} onChange={(event) => setPort(event.target.value)} inputMode="numeric" title="Port for func start" aria-label="Port" />
      </div>
      {portError && <p className="text-[11px] text-[#FCA5A5]">{portError}</p>}
      <div className="flex justify-end gap-1.5">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={!detected || Boolean(portError) || busy}>
          {busy ? 'Adding…' : 'Add app'}
        </button>
      </div>
    </form>
  )
}

const ERROR_LINE = /\b(ERROR|Exception|FAILED|BUILD FAILURE|error:)\b/
const WARN_LINE = /\b(WARN|WARNING)\b/

/** Estado y log en vivo de una app local (vista central cuando no corre o al pedir Logs). */
export function LocalAppView({ app, lines, onShowFunctions }: { app: LocalApp; lines: string[]; onShowFunctions?: () => void }) {
  const now = useNow(1000)
  const [filter, setFilter] = useState('')
  const [follow, setFollow] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  const q = filter.trim().toLowerCase()
  const shown = q ? lines.filter((line) => line.toLowerCase().includes(q)) : lines

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [shown.length, follow])

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <header className="space-y-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <h2 className="truncate text-sm font-semibold text-fg">{app.name}</h2>
          <Pill tone={STATUS_TONE[app.status]}>{app.status}</Pill>
          <span className="font-mono text-[11px] text-faint">localhost:{app.port}</span>
          <span className="ml-auto flex items-center gap-1.5">
            {onShowFunctions && (
              <button className="btn h-7 px-2" onClick={onShowFunctions}>
                Functions
              </button>
            )}
            <LocalAppActions app={app} />
          </span>
        </div>
        <p className={cx('font-mono text-[11px]', app.status === 'crashed' ? 'text-[#FCA5A5]' : 'text-muted')}>
          {app.detail}
          {app.startedAt && BUSY.has(app.status) && <span className="text-faint"> · since {formatRelative(app.startedAt, now)}</span>}
          {app.pid && <span className="text-faint"> · pid {app.pid}</span>}
        </p>
        <p className="truncate font-mono text-[10px] text-faint" title={app.scriptRoot ?? app.path}>
          {app.scriptRoot ?? app.path}
          {!app.hasLocalSettings && <span className="text-warn"> · no local.settings.json: Buswatch sets FUNCTIONS_WORKER_RUNTIME and AzureWebJobsStorage=UseDevelopmentStorage=true (see Variables)</span>}
        </p>
      </header>
      <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
        <ScrollText size={12} className="text-faint" />
        <span className="label">Logs</span>
        <div className="relative ml-2 flex-1">
          <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter: ERROR, Exception, a function name…" className="input h-7 pl-7 text-[11px]" spellCheck={false} />
        </div>
        <label className={cx('flex items-center gap-1 text-[11px]', follow ? 'text-ok' : 'text-faint')}>
          <input type="checkbox" checked={follow} onChange={(event) => setFollow(event.target.checked)} /> Follow
        </label>
        <button className="icon-btn h-7 w-7" onClick={() => void copyText(shown.join('\n'), `${shown.length} lines copied`)} aria-label="Copy logs" title="Copy logs">
          <Copy size={12} />
        </button>
        <button
          className="icon-btn h-7 w-7"
          disabled={lines.length === 0}
          onClick={() => void localAppsApi.clearLogs(app.id).catch((error: Error) => toast.error('Could not clear the logs', { description: error.message }))}
          aria-label="Clear logs"
          title="Clear logs (the app keeps running)"
        >
          <Eraser size={12} />
        </button>
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-[11px] leading-[1.45]">
        {lines.length === 0 ? (
          <EmptyState icon={<ScrollText size={18} />} title={app.status === 'stopped' ? 'Not running' : 'Waiting for output…'}>
            {app.status === 'stopped' ? 'Start it to see the build and host output here.' : ''}
          </EmptyState>
        ) : (
          shown.map((line, index) => (
            <div key={index} className={cx('whitespace-pre-wrap break-all', ERROR_LINE.test(line) ? 'text-[#FCA5A5]' : WARN_LINE.test(line) ? 'text-warn' : line.startsWith('$ ') ? 'text-[#93C5FD]' : 'text-muted')}>
              <Highlight text={line} query={q} />
            </div>
          ))
        )}
      </div>
    </main>
  )
}
