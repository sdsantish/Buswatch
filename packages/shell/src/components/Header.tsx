import { useRef, useState } from 'react'
import { ChevronRight, Command, Download, Upload, Waypoints, X } from 'lucide-react'
import type { RemoteDefinition, TraceContext } from '@buswatch/shared-sdk'
import { cx } from '@buswatch/shared-sdk/ui'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'Ctrl'

export function Header({
  remote,
  crumbs,
  onHome,
  onModuleRoot,
  onOpenPalette,
  trace,
  onTrace,
  onClearTrace,
  onExport,
  onImportFile,
}: {
  remote?: RemoteDefinition
  crumbs: string[]
  onHome: () => void
  onModuleRoot: () => void
  onOpenPalette: () => void
  trace: TraceContext | null
  onTrace: (correlationId: string) => void
  onClearTrace: () => void
  onExport: () => void
  onImportFile: (file: File) => void
}) {
  const [value, setValue] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const submit = () => {
    const id = value.trim()
    if (!id) return
    onTrace(id)
    setValue('')
  }

  return (
    <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-surface px-3">
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1 text-xs">
        <button onClick={onHome} className="rounded px-1 py-0.5 font-medium text-muted hover:bg-raised hover:text-fg">
          Buswatch
        </button>
        {remote && (
          <>
            <ChevronRight size={12} className="shrink-0 text-ghost" />
            <button
              onClick={onModuleRoot}
              className={cx('rounded px-1 py-0.5 hover:bg-raised hover:text-fg', crumbs.length ? 'text-muted' : 'font-medium text-fg')}
            >
              {remote.title}
            </button>
          </>
        )}
        {crumbs.map((crumb, index) => (
          <span key={`${index}-${crumb}`} className="flex min-w-0 items-center gap-1">
            <ChevronRight size={12} className="shrink-0 text-ghost" />
            <span
              className={cx('truncate font-mono text-[11px]', index === crumbs.length - 1 ? 'text-fg' : 'text-faint')}
              title={crumb}
            >
              {crumb}
            </span>
          </span>
        ))}
      </nav>

      <button
        onClick={onOpenPalette}
        className="flex h-7 w-[200px] shrink-0 items-center gap-2 whitespace-nowrap rounded border border-line bg-base px-2 text-xs text-ghost transition-colors hover:border-line-strong hover:text-faint"
        aria-label="Open command palette"
      >
        <Command size={12} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left">Go to module or action</span>
        <span className="kbd">{modKey} K</span>
      </button>

      {trace ? (
        <div
          className="flex h-7 w-[280px] shrink-0 animate-pop-in items-center gap-1.5 rounded border border-act-line bg-act-soft pl-2 pr-0.5 text-xs"
          title={`Tracing ${trace.correlationId} (from ${trace.source})`}
        >
          <Waypoints size={12} className="shrink-0 text-[#93C5FD]" />
          <span className="text-2xs uppercase tracking-[0.08em] text-[#93C5FD]">Tracing</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg">{trace.correlationId}</span>
          <button className="icon-btn h-6 w-6" onClick={onClearTrace} aria-label="Stop tracing">
            <X size={12} />
          </button>
        </div>
      ) : (
        <form
          className="relative w-[280px] shrink-0"
          onSubmit={(event) => {
            event.preventDefault()
            submit()
          }}
        >
          <Waypoints size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setValue('')}
            placeholder="Trace OperationId / CorrelationId"
            className="input pl-7 pr-9 font-mono"
            spellCheck={false}
            aria-label="Global correlation id"
          />
          <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2">
            <span className="kbd">↵</span>
          </span>
        </form>
      )}

      <div className="flex shrink-0 items-center gap-1 border-l border-line pl-3">
        <button className="btn btn-ghost h-7 px-2" onClick={onExport} title="Export local configuration to buswatch-workspace.json">
          <Download size={12} /> Export
        </button>
        <button className="btn btn-ghost h-7 px-2" onClick={() => fileRef.current?.click()} title="Import a buswatch-workspace.json">
          <Upload size={12} /> Import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) onImportFile(file)
            event.target.value = ''
          }}
        />
      </div>
    </header>
  )
}
