import { ArrowDown, ArrowUp } from 'lucide-react'
import { cx } from '@buswatch/shared-sdk/ui'
import type { FieldInfo } from '../api'

export function Cell({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="italic text-ghost">NULL</span>
  if (typeof value === 'boolean') return <span className={value ? 'text-ok' : 'text-[#FCA5A5]'}>{String(value)}</span>
  if (typeof value === 'number') return <span className="text-[#FCD34D]">{value}</span>
  if (typeof value === 'object') return <span className="text-[#93C5FD]">{JSON.stringify(value)}</span>
  return <>{String(value)}</>
}

export function ResultGrid({
  fields,
  rows,
  selected,
  onSelect,
  sort,
  onSort,
  filters,
  onFilter,
}: {
  fields: FieldInfo[]
  rows: Array<Record<string, unknown>>
  selected: number | null
  onSelect: (index: number) => void
  sort?: { column?: string; dir?: 'asc' | 'desc' }
  onSort?: (column: string) => void
  /** Filtro por columna (solo en la vista de tabla). */
  filters?: Record<string, string>
  onFilter?: (column: string, value: string) => void
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-max min-w-full border-separate border-spacing-0 font-mono text-[11px]">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            <th className="w-10 border-b border-r border-line px-2 py-1.5 text-right font-normal text-ghost">#</th>
            {fields.map((field) => (
              <th key={field.name} className="max-w-[320px] border-b border-r border-line px-2 py-1 text-left align-top font-normal">
                <button
                  className={cx('flex items-center gap-1 text-fg', !onSort && 'cursor-default')}
                  onClick={() => onSort?.(field.name)}
                  disabled={!onSort}
                  title={onSort ? `Sort by ${field.name}` : field.name}
                >
                  {field.name}
                  {sort?.column === field.name && (sort.dir === 'desc' ? <ArrowDown size={10} /> : <ArrowUp size={10} />)}
                </button>
                <span className="text-[10px] text-ghost">{field.dataType}</span>
                {onFilter && (
                  <input
                    className="mt-1 block h-6 w-full min-w-[90px] rounded border border-line bg-base px-1.5 text-[10px] text-fg placeholder:text-ghost focus:border-act-line focus:outline-none"
                    placeholder="ILIKE…"
                    value={filters?.[field.name] ?? ''}
                    onChange={(event) => onFilter(field.name, event.target.value)}
                    aria-label={`Filter ${field.name}`}
                    spellCheck={false}
                  />
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} onClick={() => onSelect(index)} className={cx('cursor-pointer', selected === index ? 'bg-act-soft' : 'hover:bg-raised')}>
              <td className="border-b border-r border-[rgba(255,255,255,0.04)] px-2 py-1 text-right text-ghost">{index + 1}</td>
              {fields.map((field) => (
                <td key={field.name} className="max-w-[320px] truncate border-b border-r border-[rgba(255,255,255,0.04)] px-2 py-1 text-fg">
                  <Cell value={row[field.name]} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
