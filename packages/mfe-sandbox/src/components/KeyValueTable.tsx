import { Trash2 } from 'lucide-react'
import { cx } from '@buswatch/shared-sdk/ui'
import type { KeyValue } from '../api'

/**
 * Editable key/value rows with an enable checkbox, as Postman's tables: the last row is always an empty
 * one, and typing in it adds a row. Disabled rows are kept but not sent.
 */
export function KeyValueTable({
  rows,
  onChange,
  keyPlaceholder = 'Key',
  valuePlaceholder = 'Value',
  secretValues = false,
  label,
}: {
  rows: KeyValue[]
  onChange: (rows: KeyValue[]) => void
  keyPlaceholder?: string
  valuePlaceholder?: string
  /** Values shown as password fields (environment secrets). */
  secretValues?: boolean
  label: string
}) {
  const display = [...rows, { key: '', value: '', enabled: true }]
  const update = (index: number, patch: Partial<KeyValue>) => {
    if (index === rows.length) {
      onChange([...rows, { key: '', value: '', enabled: true, ...patch }])
      return
    }
    onChange(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)))
  }
  const remove = (index: number) => onChange(rows.filter((_, position) => position !== index))

  return (
    <div className="overflow-hidden rounded border border-line" role="table" aria-label={label}>
      <div className="grid grid-cols-[28px_minmax(0,2fr)_minmax(0,3fr)_28px] border-b border-line bg-raised font-mono text-[10px] uppercase tracking-wide text-ghost" role="row">
        <span />
        <span className="px-2 py-1" role="columnheader">{keyPlaceholder}</span>
        <span className="border-l border-line px-2 py-1" role="columnheader">{valuePlaceholder}</span>
        <span />
      </div>
      {display.map((row, index) => {
        const placeholder = index === rows.length
        return (
          <div key={index} className="group grid grid-cols-[28px_minmax(0,2fr)_minmax(0,3fr)_28px] border-b border-line last:border-b-0" role="row">
            <span className="flex items-center justify-center">
              {!placeholder && (
                <input type="checkbox" className="h-3.5 w-3.5 accent-[#3B82F6]" checked={row.enabled} onChange={(event) => update(index, { enabled: event.target.checked })} aria-label={`Enable ${row.key || 'row'}`} />
              )}
            </span>
            <input
              className={cx('h-7 min-w-0 bg-transparent px-2 font-mono text-[11px] text-fg outline-none placeholder:text-ghost focus:bg-base', !row.enabled && 'text-faint line-through')}
              value={row.key}
              placeholder={placeholder ? keyPlaceholder : ''}
              onChange={(event) => update(index, { key: event.target.value })}
              spellCheck={false}
              aria-label={`${label} key ${index + 1}`}
            />
            <input
              className={cx('h-7 min-w-0 border-l border-line bg-transparent px-2 font-mono text-[11px] text-fg outline-none placeholder:text-ghost focus:bg-base', !row.enabled && 'text-faint')}
              value={row.value}
              type={secretValues && !placeholder ? 'password' : 'text'}
              placeholder={placeholder ? valuePlaceholder : ''}
              onChange={(event) => update(index, { value: event.target.value })}
              spellCheck={false}
              aria-label={`${label} value ${index + 1}`}
            />
            <span className="flex items-center justify-center">
              {!placeholder && (
                <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => remove(index)} aria-label={`Remove ${row.key || 'row'}`}>
                  <Trash2 size={11} />
                </button>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}
