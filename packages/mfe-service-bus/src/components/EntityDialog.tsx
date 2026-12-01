import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { cx } from '@buswatch/shared-sdk/ui'
import { serviceBusClient, type EntitySpec, type TopologyChange, type TopologyKind } from '../services/serviceBusClient'

const DURATION = /^P(?!$)(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+(\.\d+)?S)?)?$/
const ENTITY_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,259}$/
const SUBSCRIPTION_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/

const TITLES: Record<TopologyKind, string> = { queue: 'New queue', topic: 'New topic', subscription: 'New subscription' }

/** Avisa si el cambio quedó solo en el emulador (no se pudo escribir en config.json). */
export function announceChange(change: TopologyChange, verb: string) {
  const label = change.kind === 'subscription' ? `${change.topic}/${change.name}` : change.name
  if (change.persisted) toast.success(`${change.kind === 'queue' ? 'Queue' : change.kind === 'topic' ? 'Topic' : 'Subscription'} ${label} ${verb}`, { description: 'Applied live and saved to config.json.' })
  else toast.warning(`${label} ${verb} only in the running emulator`, { description: change.persistError })
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-muted">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-faint">{hint}</span>}
    </label>
  )
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (value: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-xs text-muted">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {children}
    </label>
  )
}

/**
 * Crea una cola, un topic o una suscripción en el emulador en caliente. Las propiedades se fijan al crear:
 * el emulador no soporta editarlas después (updateQueue/updateTopic fallan), por eso no hay modo edición.
 */
export function EntityDialog({ kind, topic, onClose, onCreated }: { kind: TopologyKind | null; topic?: string; onClose: () => void; onCreated: (change: TopologyChange) => void }) {
  const [spec, setSpec] = useState<EntitySpec>({ name: '' })
  const [busy, setBusy] = useState(false)

  // The parent passes onClose inline and re-renders on every poll and realtime event: keep the latest one in a
  // ref so the form only resets when the dialog opens (or switches kind/topic), never while typing.
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!kind) return
    setSpec({ name: '', maxDeliveryCount: kind === 'topic' ? undefined : 10, lockDuration: kind === 'topic' ? undefined : 'PT1M', defaultMessageTimeToLive: 'PT1H' })
  }, [kind, topic])

  useEffect(() => {
    if (!kind) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onCloseRef.current()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [kind])

  if (!kind) return null

  const set = <K extends keyof EntitySpec>(key: K, value: EntitySpec[K]) => setSpec((current) => ({ ...current, [key]: value }))
  const durationError = (value?: string) => (value && !DURATION.test(value) ? 'ISO-8601 duration: PT30S, PT5M, PT1H, P1D' : null)
  const nameError = !spec.name
    ? null
    : (kind === 'subscription' ? SUBSCRIPTION_NAME : ENTITY_NAME).test(spec.name)
      ? null
      : kind === 'subscription'
        ? 'Letters, digits, ".", "-", "_" (50 max)'
        : 'Letters, digits, ".", "-", "_", "/"'
  const errors = [nameError, durationError(spec.lockDuration), durationError(spec.defaultMessageTimeToLive), spec.requiresDuplicateDetection ? durationError(spec.duplicateDetectionHistoryTimeWindow) : null].filter(Boolean)
  const invalid = !spec.name || errors.length > 0 || (spec.maxDeliveryCount !== undefined && (!Number.isInteger(spec.maxDeliveryCount) || spec.maxDeliveryCount < 1))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (invalid) return
    const payload: EntitySpec = Object.fromEntries(Object.entries(spec).filter(([, value]) => value !== '' && value !== undefined)) as EntitySpec
    if (!payload.requiresDuplicateDetection) delete payload.duplicateDetectionHistoryTimeWindow
    setBusy(true)
    try {
      const change =
        kind === 'queue' ? await serviceBusClient.createQueue(payload) : kind === 'topic' ? await serviceBusClient.createTopic(payload) : await serviceBusClient.createSubscription(topic!, payload)
      announceChange(change, 'created')
      onCreated(change)
      onClose()
    } catch (failure) {
      toast.error(`Could not create the ${kind}`, { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setBusy(false)
    }
  }

  const durationInput = (key: 'lockDuration' | 'defaultMessageTimeToLive' | 'duplicateDetectionHistoryTimeWindow', placeholder: string) => (
    <input className={cx('input font-mono', durationError(spec[key]) && 'border-danger-line')} value={spec[key] ?? ''} placeholder={placeholder} onChange={(event) => set(key, event.target.value.toUpperCase())} spellCheck={false} />
  )

  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[kind]}
        onSubmit={(event) => void submit(event)}
        className="w-[440px] rounded-md border border-line-strong bg-surface shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">
            {TITLES[kind]}
            {kind === 'subscription' && <span className="ml-1 font-mono text-xs font-normal text-faint">on {topic}</span>}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <div className="space-y-3 px-4 py-3">
          <Field label="Name">
            <input className="input font-mono" value={spec.name} onChange={(event) => set('name', event.target.value)} placeholder={kind === 'subscription' ? 'my-subscription' : kind === 'queue' ? 'q-my-commands' : 't-my-events-v1'} autoFocus spellCheck={false} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            {kind !== 'topic' && (
              <Field label="Max delivery count" hint="Deliveries before dead-lettering">
                <input className="input font-mono" inputMode="numeric" value={spec.maxDeliveryCount ?? ''} onChange={(event) => set('maxDeliveryCount', event.target.value ? Number(event.target.value) : undefined)} />
              </Field>
            )}
            {kind !== 'topic' && <Field label="Lock duration">{durationInput('lockDuration', 'PT1M')}</Field>}
            <Field label="Message TTL">{durationInput('defaultMessageTimeToLive', 'PT1H')}</Field>
          </div>
          <div className="space-y-1.5">
            {kind !== 'topic' && (
              <Check checked={!!spec.requiresSession} onChange={(value) => set('requiresSession', value)}>
                Requires session (messages need a SessionId)
              </Check>
            )}
            {kind !== 'topic' && (
              <Check checked={!!spec.deadLetteringOnMessageExpiration} onChange={(value) => set('deadLetteringOnMessageExpiration', value)}>
                Dead-letter expired messages
              </Check>
            )}
            {kind !== 'subscription' && (
              <Check checked={!!spec.requiresDuplicateDetection} onChange={(value) => set('requiresDuplicateDetection', value)}>
                Duplicate detection
              </Check>
            )}
            {kind !== 'subscription' && spec.requiresDuplicateDetection && <Field label="Duplicate detection window">{durationInput('duplicateDetectionHistoryTimeWindow', 'PT5M')}</Field>}
          </div>
          {kind === 'subscription' && (
            <Field label="SQL filter (optional)" hint="Rule $Default. Empty receives every message of the topic.">
              <input className="input font-mono" value={spec.sqlFilter ?? ''} onChange={(event) => set('sqlFilter', event.target.value)} placeholder="eventType = 'payment.settled'" spellCheck={false} />
            </Field>
          )}
          {errors.length > 0 && <p className="text-[11px] text-[#FCA5A5]">{errors[0]}</p>}
          <p className="text-[10px] leading-4 text-faint">Created live in the emulator and saved to config.json, so it survives emulator restarts. The emulator can't edit properties afterwards: to change them, delete and create again.</p>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={invalid || busy}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
      </form>
    </div>
  )
}
