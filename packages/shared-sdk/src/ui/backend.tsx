import { useEffect, useMemo, useState } from 'react'
import { Container, RotateCcw, Save, X } from 'lucide-react'
import { hotConfigApi, ensureService, type EnsureServiceResult, type HotConfigSnapshot, type InfraService } from '../backend'
import { useRealtimeEvent, useRoom, type RealtimeRoom } from '../realtime'
import { toast } from '../toast'
import { cx } from './primitives'

export interface SettingsField {
  label?: string
  hint?: string
  /** Se muestra enmascarado hasta que el usuario lo revela. */
  secret?: boolean
}

type Draft = Record<string, string | boolean>

function toDraft(config: Record<string, unknown>): Draft {
  return Object.fromEntries(
    Object.entries(config).map(([key, value]) => [
      key,
      typeof value === 'boolean' ? value : typeof value === 'object' && value !== null ? JSON.stringify(value, null, 2) : String(value ?? ''),
    ]),
  )
}

/**
 * Modal de configuración en caliente para cualquier módulo: lee GET /api/<modulo>/config, arma el
 * formulario según el tipo de cada valor (texto, número, booleano u objeto JSON) y aplica con POST
 * (el backend valida, persiste y recrea sus clientes sin reiniciar).
 */
export function SettingsDialog({
  open,
  onClose,
  base,
  title,
  fields = {},
}: {
  open: boolean
  onClose: () => void
  /** /api/<modulo> */
  base: string
  title: string
  fields?: Record<string, SettingsField>
}) {
  const api = useMemo(() => hotConfigApi(base), [base])
  const [snapshot, setSnapshot] = useState<HotConfigSnapshot | null>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [revealed, setRevealed] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open) return
    setError(null)
    setRevealed(new Set())
    api
      .get()
      .then((result) => {
        setSnapshot(result)
        setDraft(toDraft(result.config))
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [open, api])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const original = snapshot?.config ?? {}
  const parse = (): Record<string, unknown> => {
    const patch: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(draft)) {
      const before = original[key]
      let next: unknown = value
      if (typeof before === 'number') next = Number(value)
      else if (typeof before === 'object' && before !== null) {
        try {
          next = JSON.parse(String(value))
        } catch {
          throw new Error(`${fields[key]?.label ?? key} is not valid JSON`)
        }
      }
      if (JSON.stringify(next) !== JSON.stringify(before)) patch[key] = next
    }
    return patch
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const patch = parse()
      if (Object.keys(patch).length === 0) {
        onClose()
        return
      }
      const result = await api.update(patch)
      setSnapshot(result)
      toast.success(`${title} settings applied`, { description: `${Object.keys(patch).join(', ')} · no restart needed` })
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const reset = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = await api.reset()
      setSnapshot(result)
      setDraft(toDraft(result.config))
      toast.success(`${title} settings reset to defaults`)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${title} settings`}
        className="flex max-h-[85vh] w-[560px] animate-pop-in flex-col rounded-md border border-line-strong bg-surface shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{title} settings</h2>
            <p className="mt-0.5 truncate font-mono text-[10px] text-faint" title={snapshot?.file}>
              {snapshot ? (snapshot.source === 'file' ? snapshot.file : 'Using defaults from the environment (nothing saved yet)') : 'Loading…'}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {snapshot &&
            Object.entries(snapshot.config).map(([key, value]) => {
              const meta = fields[key] ?? {}
              const label = meta.label ?? key
              const isDefault = JSON.stringify(snapshot.defaults[key]) === JSON.stringify(value)
              return (
                <label key={key} className="block">
                  <span className="mb-1 flex items-center justify-between text-[11px] text-faint">
                    <span>
                      {label} <span className="font-mono text-ghost">{key !== label ? key : ''}</span>
                    </span>
                    {!isDefault && <span className="text-[10px] text-act">custom</span>}
                  </span>
                  {typeof value === 'boolean' ? (
                    <input type="checkbox" checked={Boolean(draft[key])} onChange={(event) => setDraft({ ...draft, [key]: event.target.checked })} />
                  ) : typeof value === 'object' && value !== null ? (
                    <textarea
                      value={String(draft[key] ?? '')}
                      onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                      rows={Math.min(10, String(draft[key] ?? '').split('\n').length + 1)}
                      className="input h-auto py-1.5 font-mono leading-4"
                      spellCheck={false}
                    />
                  ) : (
                    <span className="flex items-center gap-1">
                      <input
                        type={meta.secret && !revealed.has(key) ? 'password' : typeof value === 'number' ? 'number' : 'text'}
                        value={String(draft[key] ?? '')}
                        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
                        className="input font-mono"
                        spellCheck={false}
                      />
                      {meta.secret && (
                        <button
                          type="button"
                          className="btn btn-ghost h-7 px-2"
                          onClick={() => setRevealed((previous) => new Set(previous).add(key))}
                          disabled={revealed.has(key)}
                        >
                          Show
                        </button>
                      )}
                    </span>
                  )}
                  {meta.hint && <span className="mt-1 block text-[10px] leading-[14px] text-ghost">{meta.hint}</span>}
                </label>
              )
            })}
          {error && <div className="rounded border border-danger-line bg-danger-soft px-3 py-2 text-xs text-[#FCA5A5]">{error}</div>}
        </div>

        <div className="flex items-center justify-between border-t border-line px-4 py-3">
          <button className="btn btn-ghost" onClick={() => void reset()} disabled={busy || snapshot?.source !== 'file'} title="Delete the saved file and use the defaults">
            <RotateCcw size={12} /> Reset to defaults
          </button>
          <div className="flex gap-2">
            <button className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={() => void save()} disabled={busy || !snapshot}>
              <Save size={12} /> {busy ? 'Applying…' : 'Apply without restart'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * Botón "Spin up": por defecto POST /api/infra/ensure-service con el progreso en la sala "infra".
 * Un módulo con su propio endpoint (p. ej. /api/service-bus/ensure-up) pasa "ensure" y "room":
 * el backend emite el mismo progreso (pull, arranque, docker compose, espera) en esa sala.
 */
export function SpinUpButton({
  service,
  label = 'Spin up container',
  onReady,
  className,
  ensure,
  room = 'infra',
}: {
  /** Preset de /api/infra/ensure-service, o cualquier nombre cuando se pasa ensure propio. */
  service: InfraService | (string & {})
  label?: string
  onReady?: () => void
  className?: string
  ensure?: () => Promise<EnsureServiceResult>
  room?: RealtimeRoom
}) {
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  useRoom(room)

  useRealtimeEvent('infra:service', (event) => busy && setProgress(`${event.containerName}: ${event.phase}${event.detail ? ` · ${event.detail}` : ''}`))
  useRealtimeEvent('infra:pull', (event) =>
    busy && setProgress(`Pulling ${event.image}${event.total ? ` · ${Math.round(((event.current ?? 0) / event.total) * 100)}%` : event.status ? ` · ${event.status}` : ''}`),
  )
  useRealtimeEvent('infra:compose', (event) => busy && event.line && setProgress(event.line.trim()))
  useRealtimeEvent('infra:ensure', (event) => busy && event.service === service && event.phase === 'waiting' && setProgress('Waiting until it answers…'))

  const run = async () => {
    setBusy(true)
    setProgress('Requesting…')
    try {
      const result = await (ensure ? ensure() : ensureService(service as InfraService))
      toast.success(result.status === 'already-running' ? `${service} was already running` : `${service} is up`, {
        description: `${result.strategy} · ${(result.elapsedMs / 1000).toFixed(1)} s`,
      })
      onReady?.()
    } catch (error) {
      toast.error(`Could not start ${service}`, { description: error instanceof Error ? error.message : String(error) })
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  return (
    <span className={cx('inline-flex min-w-0 flex-col items-stretch gap-1', className)}>
      <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>
        <Container size={12} className={cx(busy && 'animate-pulse')} /> {busy ? 'Starting…' : label}
      </button>
      {progress && <span className="truncate text-center font-mono text-[10px] text-faint" title={progress}>{progress}</span>}
    </span>
  )
}
