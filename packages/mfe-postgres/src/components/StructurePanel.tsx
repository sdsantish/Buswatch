import { useState } from 'react'
import { KeyRound, Plus, Trash2 } from 'lucide-react'
import { ErrorBanner, Pill } from '@buswatch/shared-sdk/ui'
import type { ColumnInfo, ColumnSpec } from '../api'
import { ColumnRow, columnError } from './Dialogs'

/** Columns of the table (type, NULL, default, PK, identity), add column and drop column. */
export function StructurePanel({
  columns,
  types,
  writable,
  onAdd,
  onDrop,
}: {
  columns: ColumnInfo[]
  types: string[]
  writable: boolean
  onAdd: (column: ColumnSpec) => Promise<void>
  onDrop: (column: string) => void
}) {
  const [draft, setDraft] = useState<ColumnSpec | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problem = draft && draft.name ? columnError(draft) : null

  const add = async () => {
    if (!draft) return
    setBusy(true)
    setError(null)
    try {
      await onAdd({ ...draft, name: draft.name.trim(), type: draft.type.trim(), defaultValue: draft.defaultValue?.trim() || undefined })
      setDraft(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <table className="w-full border-separate border-spacing-0 text-left font-mono text-[11px]">
        <thead className="text-faint">
          <tr>
            <th className="border-b border-line px-2 py-1.5 font-normal">Column</th>
            <th className="border-b border-line px-2 py-1.5 font-normal">Type</th>
            <th className="border-b border-line px-2 py-1.5 font-normal">Null</th>
            <th className="border-b border-line px-2 py-1.5 font-normal">Default</th>
            <th className="border-b border-line px-2 py-1.5 font-normal" />
            <th className="w-8 border-b border-line" />
          </tr>
        </thead>
        <tbody>
          {columns.map((column) => (
            <tr key={column.name} className="group hover:bg-raised">
              <td className="border-b border-[rgba(255,255,255,0.04)] px-2 py-1.5 text-fg">
                <span className="flex items-center gap-1.5">
                  {column.primaryKey && <KeyRound size={10} className="text-warn" />}
                  {column.name}
                </span>
              </td>
              <td className="border-b border-[rgba(255,255,255,0.04)] px-2 py-1.5 text-[#93C5FD]">{column.type}</td>
              <td className="border-b border-[rgba(255,255,255,0.04)] px-2 py-1.5 text-muted">{column.nullable ? 'yes' : 'no'}</td>
              <td className="max-w-[260px] truncate border-b border-[rgba(255,255,255,0.04)] px-2 py-1.5 text-muted" title={column.defaultValue ?? undefined}>
                {column.defaultValue ?? <span className="text-ghost">—</span>}
              </td>
              <td className="border-b border-[rgba(255,255,255,0.04)] px-2 py-1.5">
                <span className="flex gap-1">
                  {column.primaryKey && <Pill tone="warn">PK</Pill>}
                  {column.identity && <Pill tone="act">auto</Pill>}
                </span>
              </td>
              <td className="border-b border-[rgba(255,255,255,0.04)] px-1 text-right">
                {writable && !column.primaryKey && (
                  <button className="icon-btn h-6 w-6 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => onDrop(column.name)} title={`Drop column ${column.name}`} aria-label={`Drop column ${column.name}`}>
                    <Trash2 size={11} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {writable && (
        <div className="mt-3 space-y-2">
          {draft ? (
            <div className="space-y-2 rounded border border-line bg-surface p-2.5">
              <div className="label">New column</div>
              <ColumnRow column={draft} types={types} showKeys={false} onChange={(patch) => setDraft((current) => (current ? { ...current, ...patch } : current))} />
              {!draft.nullable && !draft.defaultValue && <p className="text-[10px] text-warn">A NOT NULL column without a default fails if the table already has rows.</p>}
              {(problem || error) && <ErrorBanner>{problem ?? error}</ErrorBanner>}
              <div className="flex justify-end gap-1.5">
                <button className="btn btn-ghost" onClick={() => setDraft(null)}>Cancel</button>
                <button className="btn btn-primary" disabled={busy || !draft.name.trim() || !draft.type.trim() || Boolean(problem)} onClick={() => void add()}>
                  {busy ? 'Adding…' : 'Add column'}
                </button>
              </div>
            </div>
          ) : (
            <button className="btn h-7 px-2" onClick={() => setDraft({ name: '', type: '', nullable: true, primaryKey: false, identity: false })}>
              <Plus size={12} /> Column
            </button>
          )}
        </div>
      )}
    </div>
  )
}
