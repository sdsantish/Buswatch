import { Copy, MousePointerClick } from 'lucide-react'
import { copyText } from '@buswatch/shared-sdk'
import { EmptyState } from '@buswatch/shared-sdk/ui'
import { JSON_TYPES, type FieldInfo } from '../api'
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

export function RowInspector({ fields, row, index }: { fields: FieldInfo[]; row: Record<string, unknown> | null; index: number | null }) {
  if (!row || index === null) {
    return (
      <aside className="flex w-[380px] shrink-0 flex-col bg-surface">
        <EmptyState icon={<MousePointerClick size={18} />} title="Select a row">Every column of the row appears here, with JSON formatted.</EmptyState>
      </aside>
    )
  }
  return (
    <aside className="flex w-[380px] shrink-0 flex-col overflow-y-auto bg-surface">
      <div className="flex items-center justify-between border-b border-line px-3 py-2.5">
        <span className="label">Row {index + 1}</span>
        <button className="btn btn-ghost h-6 px-2 text-[11px]" onClick={() => void copyText(JSON.stringify(row, null, 2), 'Row copied as JSON')}>
          <Copy size={11} /> Copy JSON
        </button>
      </div>
      <div className="divide-y divide-[rgba(255,255,255,0.04)] font-mono">
        {fields.map((field) => {
          const value = row[field.name]
          const json = JSON_TYPES.has(field.dataType) && value !== null && typeof value === 'object'
          return (
            <div key={field.name} className="group px-3 py-2">
              <div className="flex items-center gap-2">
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
    </aside>
  )
}
