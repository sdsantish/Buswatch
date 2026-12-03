import { useEffect, useState } from 'react'
import { Copy, KeyRound, MousePointerClick, Pencil, Save, Trash2, X } from 'lucide-react'
import { copyText } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { JSON_TYPES, editable, type ColumnInfo, type FieldInfo, type RowValues } from '../api'
import { Cell } from './ResultGrid'

function JsonView({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2) ?? ''
  const parts = text.split(/("(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|\btrue\b|\bfalse\b|\bnull\b)/gi)
  return (
    <pre className="mt-1 overflow-auto whitespace-pre-wrap break-all rounded border border-line bg-base p-2 text-[11px] leading-4">
      {parts.map((part, index) => {
        if (index % 2 === 0) return <span key={index} className="text-faint">{part}</span>
        const isKey = part.startsWith('"') && /^\s*:/.test(parts[index + 1] ?? '')
        const className = isKey ? 'text-[#93C5FD]' : part.startsWith('"') ? 'text-ok' : /^(true|false|null)$/i.test(part) ? 'text-warn' : 'text-[#FCD34D]'
        return <span key={index} className={className}>{part}</span>
      })}
    </pre>
  )
}

/** One field of the editor: text (multi-line for long/JSON values) with an explicit NULL toggle. */
function FieldEditor({ column, value, onChange, auto }: { column: ColumnInfo; value: string | null | undefined; onChange: (value: string | null) => void; auto: boolean }) {
  const isNull = value === null
  const long = JSON_TYPES.has(column.type) || (value?.length ?? 0) > 60 || /text|json|xml|max\)/i.test(column.type)
  const placeholder = auto ? 'auto' : column.defaultValue ? `default: ${column.defaultValue}` : ''
  return (
    <div className="space-y-1">
      {long ? (
        <textarea
          className={cx('input h-[72px] resize-y py-1.5 font-mono text-[11px]', isNull && 'italic text-ghost')}
          value={isNull ? '' : (value ?? '')}
          placeholder={isNull ? 'NULL' : placeholder}
          disabled={isNull}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
        />
      ) : (
        <input
          className={cx('input h-7 font-mono text-[11px]', isNull && 'italic text-ghost')}
          value={isNull ? '' : (value ?? '')}
          placeholder={isNull ? 'NULL' : placeholder}
          disabled={isNull}
          onChange={(event) => onChange(event.target.value)}
          spellCheck={false}
        />
      )}
      {column.nullable && (
        <label className="flex items-center gap-1 text-[10px] text-faint">
          <input type="checkbox" checked={isNull} onChange={(event) => onChange(event.target.checked ? null : '')} /> NULL
        </label>
      )}
    </div>
  )
}

export type RowMode = 'view' | 'edit' | 'new'

/**
 * Right panel: the selected row (with JSON formatted), or the editor to change it or insert a new one.
 * Editing needs the table's columns and a primary key; inserts leave untouched columns to their defaults.
 */
export function RowInspector({
  fields,
  row,
  index,
  columns,
  mode,
  writable,
  onMode,
  onUpdate,
  onInsert,
  onDelete,
}: {
  fields: FieldInfo[]
  row: Record<string, unknown> | null
  index: number | null
  /** Columns of the browsed table (null in the SQL console). */
  columns: ColumnInfo[] | null
  mode: RowMode
  writable: boolean
  onMode: (mode: RowMode) => void
  onUpdate: (key: RowValues, values: RowValues) => Promise<void>
  onInsert: (values: RowValues) => Promise<void>
  onDelete: (key: RowValues) => void
}) {
  const [draft, setDraft] = useState<Record<string, string | null>>({})
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const primary = columns?.filter((column) => column.primaryKey).map((column) => column.name) ?? []
  const canEdit = Boolean(writable && columns && primary.length)

  // The editor starts from the row (edit) or empty (new) when it opens or the selection moves. Not on every
  // refresh of the grid: the row object is recreated by each reload and would wipe what is being typed.
  useEffect(() => {
    setError(null)
    setTouched(new Set())
    if (mode === 'edit' && row) setDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, editable(value)])))
    if (mode === 'new') setDraft({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, index])

  const key = (): RowValues => Object.fromEntries(primary.map((name) => [name, editable(row?.[name])]))
  const set = (name: string, value: string | null) => {
    setDraft((current) => ({ ...current, [name]: value }))
    setTouched((current) => new Set(current).add(name))
  }

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const values = Object.fromEntries([...touched].map((name) => [name, draft[name] ?? null]))
      if (mode === 'new') await onInsert(values)
      else await onUpdate(key(), values)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  if (mode !== 'view' && columns) {
    return (
      <SidePanel id="postgres.RowInspector" side="right" defaultWidth={380} className="flex flex-col bg-surface">
        <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
          <span className="label">{mode === 'new' ? 'New row' : `Edit row ${index !== null ? index + 1 : ''}`}</span>
          <button className="icon-btn h-6 w-6" onClick={() => onMode('view')} aria-label="Cancel">
            <X size={13} />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
          {columns.map((column) => {
            const auto = mode === 'new' && column.identity
            return (
              <div key={column.name} className="space-y-1">
                <div className="flex items-center gap-1.5 font-mono">
                  {column.primaryKey && <KeyRound size={10} className="text-warn" />}
                  <span className="text-[11px] text-[#93C5FD]">{column.name}</span>
                  <span className="text-[10px] text-ghost">{column.type}</span>
                  {touched.has(column.name) && <span className="ml-auto text-[10px] text-warn">changed</span>}
                </div>
                {auto && !touched.has(column.name) ? (
                  <button className="text-[10px] text-faint hover:text-fg" onClick={() => set(column.name, '')}>
                    Generated automatically · set a value
                  </button>
                ) : (
                  <FieldEditor column={column} value={mode === 'new' && !touched.has(column.name) ? undefined : draft[column.name]} onChange={(value) => set(column.name, value)} auto={auto} />
                )}
              </div>
            )
          })}
        </div>
        <div className="space-y-2 border-t border-line p-3">
          {error && <ErrorBanner>{error}</ErrorBanner>}
          <p className="text-[10px] text-faint">{mode === 'new' ? 'Untouched columns take their default (or NULL).' : 'Only the changed columns are written. Values are cast by the database.'}</p>
          <div className="flex justify-end gap-1.5">
            <button className="btn btn-ghost" onClick={() => onMode('view')}>Cancel</button>
            <button className="btn btn-primary" disabled={busy || (mode === 'edit' && touched.size === 0)} onClick={() => void submit()}>
              <Save size={12} /> {mode === 'new' ? 'Insert row' : 'Save changes'}
            </button>
          </div>
        </div>
      </SidePanel>
    )
  }

  if (!row || index === null) {
    return (
      <SidePanel id="postgres.RowInspector" side="right" defaultWidth={380} className="flex flex-col bg-surface">
        <EmptyState icon={<MousePointerClick size={18} />} title="Select a row">
          Every column of the row appears here, with JSON formatted.{writable && columns ? ' Edit or delete it from here, or add one with + Row.' : ''}
        </EmptyState>
      </SidePanel>
    )
  }

  return (
    <SidePanel id="postgres.RowInspector" side="right" defaultWidth={380} className="flex flex-col overflow-y-auto bg-surface">
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        <span className="label mr-auto">Row {index + 1}</span>
        {columns && writable && (
          <>
            <button className="btn h-6 px-2 text-[11px]" disabled={!canEdit} onClick={() => onMode('edit')} title={canEdit ? 'Edit this row' : 'The table has no primary key: edit it with SQL'}>
              <Pencil size={11} /> Edit
            </button>
            <button className="btn h-6 px-2 text-[11px] text-[#FCA5A5]" disabled={!canEdit} onClick={() => onDelete(key())} title={canEdit ? 'Delete this row' : 'The table has no primary key: delete it with SQL'}>
              <Trash2 size={11} /> Delete
            </button>
          </>
        )}
        <button className="btn btn-ghost h-6 px-2 text-[11px]" onClick={() => void copyText(JSON.stringify(row, null, 2), 'Row copied as JSON')}>
          <Copy size={11} /> JSON
        </button>
      </div>
      <div className="divide-y divide-[rgba(255,255,255,0.04)] font-mono">
        {fields.map((field) => {
          const value = row[field.name]
          const json = JSON_TYPES.has(field.dataType) && value !== null && typeof value === 'object'
          return (
            <div key={field.name} className="group px-3 py-2">
              <div className="flex items-center gap-2">
                {primary.includes(field.name) && <KeyRound size={10} className="text-warn" />}
                <span className="text-[11px] text-[#93C5FD]">{field.name}</span>
                <span className="text-[10px] text-ghost">{field.dataType}</span>
                <button
                  className="icon-btn ml-auto h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100"
                  onClick={() => void copyText(typeof value === 'string' ? value : JSON.stringify(value), `${field.name} copied`)}
                  aria-label={`Copy ${field.name}`}
                >
                  <Copy size={10} />
                </button>
              </div>
              {json ? (
                <JsonView value={value} />
              ) : (
                <p className="mt-0.5 whitespace-pre-wrap break-all text-[11px] text-fg">
                  <Cell value={value} />
                </p>
              )}
            </div>
          )
        })}
      </div>
    </SidePanel>
  )
}
