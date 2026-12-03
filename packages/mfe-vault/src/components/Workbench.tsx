import { useEffect, useState } from 'react'
import { Copy, Download, Dices, Eye, EyeOff, Save, Trash2 } from 'lucide-react'
import { copyText, toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, cx } from '@buswatch/shared-sdk/ui'
import { FLAG_PATTERN, FORMATS, KEY_PATTERN, generators, vaultApi, type ExportFormat, type ItemInput, type VaultItem, type VaultView } from '../api'

export function Editor({
  item,
  kind,
  label,
  labels,
  onSaved,
  onDeleted,
}: {
  /** null = crear. */
  item: (VaultItem & { inherited: boolean }) | null
  kind: 'secret' | 'flag'
  label: string
  labels: string[]
  onSaved: (next: VaultView, saved: ItemInput) => void
  onDeleted: (next: VaultView) => void
}) {
  const [draft, setDraft] = useState<ItemInput>(() => blank(kind, label))
  const [showValue, setShowValue] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    setDraft(item ? { kind: item.kind, key: item.key, label: item.label, value: item.value, enabled: item.enabled, description: item.description, contentType: item.contentType } : blank(kind, label))
    setShowValue(false)
  }, [item, kind, label])

  const isSecret = draft.kind === 'secret'
  const keyError = !draft.key ? null : isSecret ? (KEY_PATTERN.test(draft.key) ? null : 'Letters, digits and . _ : / -') : FLAG_PATTERN.test(draft.key) ? null : 'Letters, digits and . _ -'
  const valid = draft.key && !keyError && (!isSecret || draft.value !== undefined)
  // Un item heredado se edita en su label (default); "Override" lo copia al label activo.
  const overriding = item?.inherited

  const save = async (asOverride = false) => {
    if (!valid) return
    const payload: ItemInput = { ...draft, label: asOverride ? label : draft.label, value: isSecret ? (draft.value ?? '') : undefined }
    setBusy(true)
    try {
      const next = item && !asOverride ? await vaultApi.update(item.id, payload) : await vaultApi.create(payload)
      toast.success(`${payload.key} ${item && !asOverride ? 'updated' : 'created'}`, { description: `label ${payload.label}` })
      onSaved(next, payload)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!item) return
    setBusy(true)
    try {
      onDeleted(await vaultApi.remove(item.id))
      toast.success(`${item.key} deleted`, { description: `label ${item.label}` })
      setConfirmDelete(false)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const set = <K extends keyof ItemInput>(key: K, value: ItemInput[K]) => setDraft((current) => ({ ...current, [key]: value }))

  return (
    <section className="space-y-2 border-b border-line p-3" onKeyDown={(event) => (event.ctrlKey || event.metaKey) && event.key === 's' && (event.preventDefault(), void save())}>
      <div className="flex items-center justify-between">
        <span className="label">{item ? `Edit ${isSecret ? 'secret' : 'flag'}` : `New ${isSecret ? 'secret' : 'feature flag'}`}</span>
        {item && <span className="font-mono text-[10px] text-faint">v{item.version}</span>}
      </div>
      {overriding && (
        <p className="rounded border border-warn-line bg-warn-soft px-2 py-1.5 text-[11px] text-warn">
          Inherited from default. Saving changes the default value; “Override in {label}” creates a copy in this label.
        </p>
      )}
      <input className="input font-mono" placeholder={isSecret ? 'Database--ConnectionString' : 'NewCheckout'} value={draft.key} onChange={(event) => set('key', event.target.value)} spellCheck={false} aria-label="Key" />
      {keyError && <p className="text-[11px] text-[#FCA5A5]">{keyError}</p>}
      <select className="input font-mono" value={draft.label} onChange={(event) => set('label', event.target.value)} aria-label="Label">
        {labels.map((name) => <option key={name}>{name}</option>)}
      </select>
      {isSecret && (
        <>
          <div className="relative">
            <textarea
              className={cx('input h-[64px] resize-y py-1.5 pr-8 font-mono text-[11px]', !showValue && draft.value && '[-webkit-text-security:disc]')}
              placeholder="Value"
              value={draft.value ?? ''}
              onChange={(event) => set('value', event.target.value)}
              spellCheck={false}
              aria-label="Value"
            />
            <button className="icon-btn absolute right-1 top-1 h-6 w-6" onClick={() => setShowValue((value) => !value)} aria-label={showValue ? 'Hide value' : 'Show value'}>
              {showValue ? <EyeOff size={12} /> : <Eye size={12} />}
            </button>
          </div>
          <div className="flex items-center gap-1">
            <Dices size={12} className="text-faint" />
            {(
              [
                ['base64url', () => generators.base64url()],
                ['hex', () => generators.hex()],
                ['UUID', () => generators.uuid()],
              ] as const
            ).map(([name, make]) => (
              <button key={name} className="btn btn-ghost h-6 px-2 text-[11px]" onClick={() => (set('value', make()), setShowValue(true))} title={`Generate a ${name} value with Web Crypto`}>
                {name}
              </button>
            ))}
          </div>
          <input className="input font-mono" placeholder="Content type (optional): text/plain" value={draft.contentType ?? ''} onChange={(event) => set('contentType', event.target.value || undefined)} spellCheck={false} />
        </>
      )}
      <input className="input" placeholder="Description (optional)" value={draft.description ?? ''} onChange={(event) => set('description', event.target.value || undefined)} />
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={draft.enabled} onChange={(event) => set('enabled', event.target.checked)} /> Enabled
      </label>
      <div className="flex gap-1.5">
        <button className="btn btn-primary flex-1 justify-center" onClick={() => void save()} disabled={!valid || busy} title="Ctrl+S">
          <Save size={12} /> {item ? 'Save' : 'Create'}
        </button>
        {overriding && (
          <button className="btn" onClick={() => void save(true)} disabled={!valid || busy}>
            Override in {label}
          </button>
        )}
        {item && (
          <button className="btn btn-danger" onClick={() => setConfirmDelete(true)} disabled={busy} aria-label="Delete">
            <Trash2 size={12} />
          </button>
        )}
      </div>
      <ConfirmDialog open={confirmDelete} title="Delete item" confirmLabel="Delete" busy={busy} onCancel={() => setConfirmDelete(false)} onConfirm={() => void remove()}>
        Delete <span className="font-mono text-fg">{item?.key}</span> from label <span className="font-mono text-fg">{item?.label}</span>? Apps reading it get a 404 from now on.
      </ConfirmDialog>
    </section>
  )
}

function blank(kind: 'secret' | 'flag', label: string): ItemInput {
  return { kind, key: '', label, value: kind === 'secret' ? '' : undefined, enabled: true }
}

export function QuickExport({ label, revision }: { label: string; revision: number }) {
  const [format, setFormat] = useState<ExportFormat>('env')
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const meta = FORMATS.find((item) => item.id === format)!

  // Vista previa real: el backend genera el archivo cada vez que cambia el vault, el label o el formato.
  useEffect(() => {
    let cancelled = false
    vaultApi
      .exportText(format, label)
      .then((result) => !cancelled && (setText(result), setError(null)))
      .catch((failure: unknown) => !cancelled && setError(failure instanceof Error ? failure.message : String(failure)))
    return () => {
      cancelled = true
    }
  }, [format, label, revision])

  return (
    <section className="flex min-h-0 flex-1 flex-col p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="label">Quick export</span>
        <span className="font-mono text-[10px] text-faint">{label}</span>
      </div>
      <div className="mb-2 flex rounded border border-line p-0.5" role="tablist">
        {FORMATS.map((item) => (
          <button key={item.id} role="tab" aria-selected={format === item.id} onClick={() => setFormat(item.id)} className={cx('h-6 flex-1 rounded-sm px-2 text-[11px]', format === item.id ? 'bg-raised text-fg' : 'text-faint hover:text-fg')}>
            {item.label}
          </button>
        ))}
      </div>
      <pre className="min-h-[120px] flex-1 overflow-auto rounded border border-line bg-base p-2 font-mono text-[11px] leading-4 text-fg">{error ? <span className="text-[#FCA5A5]">{error}</span> : text}</pre>
      <div className="mt-2 flex gap-1.5">
        <button className="btn flex-1 justify-center" onClick={() => void copyText(text, `${meta.fileName} copied`)} disabled={!text}>
          <Copy size={12} /> Copy
        </button>
        <a className="btn flex-1 justify-center" href={vaultApi.exportUrl(format, label, true)} download={meta.fileName} onClick={() => toast.success(`Downloading ${meta.fileName}`, { description: `label ${label}` })}>
          <Download size={12} /> Download
        </a>
      </div>
    </section>
  )
}
