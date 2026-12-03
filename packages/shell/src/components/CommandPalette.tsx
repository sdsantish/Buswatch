import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CornerDownLeft, Search } from 'lucide-react'
import { cx } from '@buswatch/shared-sdk/ui'

export interface PaletteCommand {
  id: string
  group: 'Modules' | 'Actions'
  title: string
  subtitle?: string
  icon: ReactNode
  /** Texto a la derecha: estado, atajo, etc. */
  hint?: ReactNode
  keywords?: string
  disabled?: boolean
  run: () => void | Promise<void>
}

/** Puntúa una coincidencia: prefijo > palabra > subcadena > iniciales. 0 = no coincide. */
function score(command: PaletteCommand, query: string): number {
  if (!query) return 1
  const title = command.title.toLowerCase()
  const haystack = `${title} ${command.subtitle ?? ''} ${command.keywords ?? ''}`.toLowerCase()
  if (title.startsWith(query)) return 4
  if (title.split(/[\s/·-]+/).some((word) => word.startsWith(query))) return 3
  if (haystack.includes(query)) return 2
  const initials = title.split(/[\s/·-]+/).map((word) => word[0]).join('')
  return initials.startsWith(query) ? 1 : 0
}

export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: PaletteCommand[] }) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  const results = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    return commands
      .map((command, index) => ({ command, index, score: score(command, normalized) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map((item) => item.command)
  }, [commands, query])

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  const run = (command: PaletteCommand | undefined) => {
    if (!command || command.disabled) return
    onClose()
    void command.run()
  }

  const groups = (['Modules', 'Actions'] as const)
    .map((group) => ({ group, items: results.filter((command) => command.group === group) }))
    .filter((entry) => entry.items.length)
  // Índices planos en el orden visual (por grupo), para que las flechas sigan lo que se ve.
  const ordered = groups.flatMap((entry) => entry.items)

  return (
    <div className="fixed inset-0 z-50 flex animate-fade-in justify-center bg-black/55 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="flex h-fit max-h-[70vh] w-[600px] animate-pop-in flex-col overflow-hidden rounded-lg border border-line-strong bg-surface shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={15} className="text-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setActive((index) => (ordered.length ? (index + 1) % ordered.length : 0))
              } else if (event.key === 'ArrowUp') {
                event.preventDefault()
                setActive((index) => (ordered.length ? (index - 1 + ordered.length) % ordered.length : 0))
              } else if (event.key === 'Enter') {
                event.preventDefault()
                run(ordered[active])
              } else if (event.key === 'Escape') {
                event.preventDefault()
                onClose()
              }
            }}
            placeholder="Jump to a module or run an action…"
            className="h-12 flex-1 bg-transparent text-sm text-fg placeholder:text-ghost focus:outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={ordered[active] ? `palette-${ordered[active].id}` : undefined}
            spellCheck={false}
          />
          <span className="kbd">Esc</span>
        </div>

        <div ref={listRef} id="palette-list" role="listbox" className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {ordered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-faint">No module or action matches “{query}”.</p>
          ) : (
            groups.map((entry) => (
              <div key={entry.group} className="mb-1">
                <div className="label px-2.5 pb-1 pt-2">{entry.group}</div>
                {entry.items.map((command) => {
                  const index = ordered.indexOf(command)
                  const selected = index === active
                  return (
                    <div
                      key={command.id}
                      id={`palette-${command.id}`}
                      role="option"
                      aria-selected={selected}
                      aria-disabled={command.disabled}
                      data-index={index}
                      onMouseMove={() => setActive(index)}
                      onClick={() => run(command)}
                      className={cx(
                        'flex h-10 cursor-pointer items-center gap-3 rounded-md px-2.5',
                        selected ? 'bg-act-soft' : 'hover:bg-raised',
                        command.disabled && 'cursor-not-allowed opacity-45',
                      )}
                    >
                      <span className={cx('shrink-0', selected ? 'text-[#93C5FD]' : 'text-faint')}>{command.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs text-fg">{command.title}</span>
                        {command.subtitle && <span className="block truncate font-mono text-[10px] text-faint">{command.subtitle}</span>}
                      </span>
                      {command.hint && <span className="flex shrink-0 items-center gap-1.5 text-2xs text-faint">{command.hint}</span>}
                      {selected && <CornerDownLeft size={12} className="shrink-0 text-faint" />}
                    </div>
                  )
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-line px-3 py-1.5 text-2xs text-ghost">
          <span><span className="kbd">↑</span> <span className="kbd">↓</span> navigate</span>
          <span><span className="kbd">↵</span> run</span>
          <span className="ml-auto">{ordered.length} result{ordered.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  )
}
