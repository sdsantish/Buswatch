import { useState, type FormEvent } from 'react'
import { Flag, KeyRound, Plus, Settings2, Tag, Trash2, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, Pill, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { DEFAULT_LABEL, LABEL_PATTERN, vaultApi, type VaultView } from '../api'

export type StateFilter = 'all' | 'enabled' | 'disabled'

export function LabelsPanel({
  view,
  label,
  onLabel,
  onChange,
  stateFilter,
  onStateFilter,
  onOpenSettings,
}: {
  view?: VaultView
  label: string
  onLabel: (label: string) => void
  onChange: (next: VaultView) => void
  stateFilter: StateFilter
  onStateFilter: (filter: StateFilter) => void
  onOpenSettings: () => void
}) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [toDelete, setToDelete] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const labels = view?.labels ?? [DEFAULT_LABEL]
  const own = view?.items.filter((item) => item.label === label) ?? []
  const activeSecrets = own.filter((item) => item.kind === 'secret' && item.enabled).length
  const enabledFlags = own.filter((item) => item.kind === 'flag' && item.enabled).length
  const nameError = name && !LABEL_PATTERN.test(name) ? 'Letters, digits and . _ -' : labels.includes(name) ? 'Already exists' : null

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (!name || nameError) return
    setBusy(true)
    try {
      onChange(await vaultApi.createLabel(name))
      toast.success(`Label ${name} created`)
      onLabel(name)
      setName('')
      setAdding(false)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!toDelete) return
    setBusy(true)
    try {
      onChange(await vaultApi.deleteLabel(toDelete))
      toast.success(`Label ${toDelete} deleted`)
      if (label === toDelete) onLabel(DEFAULT_LABEL)
      setToDelete(null)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SidePanel id="vault.LabelsPanel" side="left" defaultWidth={248} className="flex flex-col overflow-y-auto border-r border-line bg-surface">
      <section className="border-b border-line p-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="label">Labels</span>
            <Pill>{labels.length}</Pill>
          </span>
          <span className="flex">
            <button className="icon-btn h-6 w-6" onClick={() => setAdding((value) => !value)} title="New label" aria-label="New label">
              {adding ? <X size={13} /> : <Plus size={13} />}
            </button>
            <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Vault settings (applied without restart)" aria-label="Vault settings">
              <Settings2 size={13} />
            </button>
          </span>
        </div>
        {adding && (
          <form onSubmit={(event) => void create(event)} className="mb-2 space-y-1">
            <input className="input font-mono" placeholder="docker, qa, local-bantotal…" value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setAdding(false)} autoFocus spellCheck={false} />
            {nameError && <p className="text-[11px] text-[#FCA5A5]">{nameError}</p>}
            <button type="submit" className="btn btn-primary w-full justify-center" disabled={!name || Boolean(nameError) || busy}>Create label</button>
          </form>
        )}
        {labels.map((item) => {
          const count = view?.items.filter((entry) => entry.label === item).length ?? 0
          const active = item === label
          return (
            <div key={item} className={cx('group relative flex h-7 items-center rounded', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}>
              {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
              <button onClick={() => onLabel(item)} className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2 text-left">
                <Tag size={11} className="shrink-0 text-faint" />
                <span className="truncate font-mono text-xs">{item}</span>
              </button>
              <Pill quiet>{count}</Pill>
              {item !== DEFAULT_LABEL && (
                <button
                  className="icon-btn mr-1 h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100"
                  onClick={() => setToDelete(item)}
                  title={count ? `Holds ${count} item(s): move or delete them first` : `Delete ${item}`}
                  aria-label={`Delete label ${item}`}
                  disabled={count > 0}
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          )
        })}
        {view && label !== DEFAULT_LABEL && (
          <p className="mt-2 text-[10px] leading-4 text-faint">
            {view.inheritDefaultLabel ? `Inherits every key of ${DEFAULT_LABEL} it does not redefine.` : `Inheritance from ${DEFAULT_LABEL} is off (Settings).`}
          </p>
        )}
      </section>

      <section className="grid grid-cols-2 gap-2 border-b border-line p-3">
        <div className="rounded border border-line bg-base p-2">
          <KeyRound size={12} className="mb-1 text-ok" />
          <p className="font-mono text-lg leading-6 text-fg">{activeSecrets}</p>
          <p className="text-[10px] text-faint">active secrets</p>
        </div>
        <div className="rounded border border-line bg-base p-2">
          <Flag size={12} className="mb-1 text-warn" />
          <p className="font-mono text-lg leading-6 text-fg">{enabledFlags}</p>
          <p className="text-[10px] text-faint">enabled flags</p>
        </div>
        <p className="col-span-2 text-[10px] text-faint">Defined in <span className="font-mono">{label}</span> (inherited keys not counted).</p>
      </section>

      <section className="p-3">
        <div className="mb-1.5 label">State</div>
        <div className="flex gap-1">
          {(['all', 'enabled', 'disabled'] as const).map((item) => (
            <button key={item} onClick={() => onStateFilter(item)} className={cx('h-6 rounded-full border px-2.5 text-[11px] capitalize', stateFilter === item ? 'border-act-line bg-act-soft text-fg' : 'border-line text-faint hover:text-fg')}>
              {item}
            </button>
          ))}
        </div>
      </section>

      {view && <p className="mt-auto truncate border-t border-line px-3 py-2 font-mono text-[10px] text-ghost" title={view.file}>{view.file}</p>}

      <ConfirmDialog open={toDelete !== null} title="Delete label" confirmLabel="Delete" busy={busy} onCancel={() => setToDelete(null)} onConfirm={() => void remove()}>
        Delete the empty label <span className="font-mono text-fg">{toDelete}</span>?
      </ConfirmDialog>
    </SidePanel>
  )
}
