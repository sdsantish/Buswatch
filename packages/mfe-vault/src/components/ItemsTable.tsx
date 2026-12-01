import { useState } from 'react'
import { Copy, Eye, EyeOff, Flag, KeyRound, Plus, Search, X } from 'lucide-react'
import { copyText, formatRelative, toast, useNow } from '@buswatch/shared-sdk'
import { EmptyState, Highlight, Pill, cx } from '@buswatch/shared-sdk/ui'
import { vaultApi, type VaultItem, type VaultView } from '../api'

export type ItemsTab = 'secrets' | 'flags'

type Row = VaultItem & { inherited: boolean }

function Switch({ checked, onChange, disabled, label }: { checked: boolean; onChange: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={cx('relative h-[18px] w-8 shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-50', checked ? 'border-ok-line bg-ok' : 'border-line bg-raised')}
    >
      <span className={cx('absolute top-[2px] h-3 w-3 rounded-full bg-white transition-transform duration-150', checked ? 'translate-x-[15px]' : 'translate-x-[2px]')} />
    </button>
  )
}

export function ItemsTable({
  tab,
  onTab,
  rows,
  counts,
  query,
  onQuery,
  selectedId,
  onSelect,
  onNew,
  onChange,
}: {
  tab: ItemsTab
  onTab: (tab: ItemsTab) => void
  rows: Row[]
  counts: { secrets: number; flags: number }
  query: string
  onQuery: (value: string) => void
  selectedId: string | null
  onSelect: (item: Row) => void
  onNew: () => void
  onChange: (next: VaultView) => void
}) {
  const now = useNow(30_000)
  const [revealed, setRevealed] = useState<Set<string>>(new Set())
  const [toggling, setToggling] = useState<string | null>(null)
  const q = query.trim().toLowerCase()

  const toggle = async (item: Row) => {
    setToggling(item.id)
    try {
      onChange(await vaultApi.toggle(item.id))
      toast.success(`${item.key} ${item.enabled ? 'disabled' : 'enabled'}`, { description: `label ${item.label}` })
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setToggling(null)
    }
  }

  const reveal = (id: string) =>
    setRevealed((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <main className="flex min-w-0 flex-1 flex-col border-r border-line bg-base">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <div className="flex rounded border border-line p-0.5" role="tablist">
          {(['secrets', 'flags'] as const).map((item) => (
            <button key={item} role="tab" aria-selected={tab === item} onClick={() => onTab(item)} className={cx('flex h-6 items-center gap-1.5 rounded-sm px-2 text-xs', tab === item ? 'bg-raised text-fg' : 'text-faint hover:text-fg')}>
              {item === 'secrets' ? <KeyRound size={12} /> : <Flag size={12} />}
              {item === 'secrets' ? 'Secrets' : 'Feature flags'}
              <Pill>{counts[item]}</Pill>
            </button>
          ))}
        </div>
        <div className="relative flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={query} onChange={(event) => onQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && onQuery('')} placeholder="Key, name or description" className="input pl-7 pr-7" spellCheck={false} />
          {query && (
            <button className="icon-btn absolute right-1.5 top-1/2 h-5 w-5 -translate-y-1/2" onClick={() => onQuery('')} aria-label="Clear search">
              <X size={12} />
            </button>
          )}
        </div>
        <button className="btn btn-primary" onClick={onNew}>
          <Plus size={12} /> Add {tab === 'secrets' ? 'secret' : 'flag'}
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <EmptyState icon={tab === 'secrets' ? <KeyRound size={18} /> : <Flag size={18} />} title={q ? `Nothing matches “${query}”` : tab === 'secrets' ? 'No secrets in this label' : 'No feature flags in this label'}>
            {q ? '' : 'Use Add to create one; it is written to the vault file right away.'}
          </EmptyState>
        ) : (
          rows.map((item) => {
            const active = item.id === selectedId
            const shown = revealed.has(item.id)
            return (
              <div key={`${item.id}-${item.inherited}`} className={cx('group flex min-h-[40px] items-center gap-3 border-b border-[rgba(255,255,255,0.04)] pr-3', active ? 'bg-act-soft' : 'hover:bg-raised', !item.enabled && 'opacity-60')}>
                <button onClick={() => onSelect(item)} aria-pressed={active} className="flex min-w-0 flex-1 flex-col items-start gap-0.5 py-1.5 pl-3 text-left">
                  <span className="flex max-w-full items-center gap-1.5">
                    <span className="truncate font-mono text-xs text-fg" title={item.key}>
                      <Highlight text={item.key} query={q} />
                    </span>
                    <Pill quiet={item.label === 'default'} tone={item.inherited ? 'neutral' : 'act'} title={item.inherited ? 'Inherited from default' : undefined}>
                      {item.inherited ? `↳ ${item.label}` : item.label}
                    </Pill>
                  </span>
                  {item.description && (
                    <span className="max-w-full truncate text-[11px] text-faint">
                      <Highlight text={item.description} query={q} />
                    </span>
                  )}
                </button>
                {item.kind === 'secret' ? (
                  <>
                    <span className={cx('w-[180px] shrink-0 truncate font-mono text-[11px]', shown ? 'text-fg' : 'tracking-widest text-faint')} title={shown ? item.value : undefined}>
                      {shown ? item.value || '(empty)' : '••••••••••••'}
                    </span>
                    <button className="icon-btn h-6 w-6" onClick={() => reveal(item.id)} aria-label={shown ? `Hide ${item.key}` : `Reveal ${item.key}`} title={shown ? 'Hide' : 'Reveal'}>
                      {shown ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                    <button className="icon-btn h-6 w-6" onClick={() => void copyText(item.value ?? '', `${item.key} copied`)} aria-label={`Copy ${item.key}`} title="Copy value">
                      <Copy size={12} />
                    </button>
                    <Pill tone={item.enabled ? 'ok' : 'neutral'}>{item.enabled ? 'Enabled' : 'Disabled'}</Pill>
                  </>
                ) : (
                  <Switch checked={item.enabled} disabled={toggling === item.id} onChange={() => void toggle(item)} label={`${item.enabled ? 'Disable' : 'Enable'} ${item.key} (${item.label})`} />
                )}
                <span className="w-[72px] shrink-0 text-right font-mono text-[10px] text-faint" title={item.updatedAt}>
                  v{item.version} · {formatRelative(item.updatedAt, now)}
                </span>
              </div>
            )
          })
        )}
      </div>
    </main>
  )
}
