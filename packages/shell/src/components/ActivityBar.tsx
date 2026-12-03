import { Fragment, useState } from 'react'
import { Activity } from 'lucide-react'
import { CATEGORIES, REMOTES, type RemoteDefinition, type RemoteId } from '@buswatch/shared-sdk'
import { cx } from '@buswatch/shared-sdk/ui'
import type { RemoteHealth } from '../remotes'
import { RemoteIcon } from '../icons'

export const shortcutFor = (id: RemoteId) => `Alt+${(REMOTES.findIndex((remote) => remote.id === id) + 1) % 10}`

export function ActivityBar({
  activeId,
  health,
  onSelect,
  onHome,
  homeActive,
}: {
  activeId?: RemoteId
  health: Record<RemoteId, RemoteHealth>
  onSelect: (remote: RemoteDefinition) => void
  onHome: () => void
  homeActive: boolean
}) {
  return (
    <nav aria-label="Modules" className="flex w-[52px] shrink-0 flex-col items-center border-r border-line bg-surface py-2">
      <TooltipButton
        label="Buswatch home"
        detail="All modules and their status"
        active={homeActive}
        onClick={onHome}
        className="mb-1 border border-ok-line bg-ok-soft text-ok hover:bg-ok-soft hover:text-ok"
      >
        <Activity size={17} />
      </TooltipButton>

      {CATEGORIES.map((category) => (
        <Fragment key={category.id}>
          <div className="my-2 h-px w-6 bg-line" role="separator" aria-label={category.title} title={category.title} />
          {REMOTES.filter((remote) => remote.category === category.id).map((remote) => {
            const state = health[remote.id]
            return (
              <TooltipButton
                key={remote.id}
                label={remote.title}
                shortcut={shortcutFor(remote.id)}
                detail={
                  state.bundled
                    ? 'Bundled in shell'
                    : state.status === 'up'
                    ? `Online · ${state.latencyMs} ms`
                    : state.status === 'down'
                      ? `Offline · port ${remote.port}`
                      : 'Checking…'
                }
                category={category.title}
                active={activeId === remote.id}
                onClick={() => onSelect(remote)}
                status={state.status}
              >
                <RemoteIcon icon={remote.icon} />
              </TooltipButton>
            )
          })}
        </Fragment>
      ))}
    </nav>
  )
}

function TooltipButton({
  label,
  detail,
  shortcut,
  category,
  active,
  status,
  onClick,
  className,
  children,
}: {
  label: string
  detail: string
  shortcut?: string
  category?: string
  active: boolean
  status?: RemoteHealth['status']
  onClick: () => void
  className?: string
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        onClick={onClick}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={`${label}${shortcut ? ` (${shortcut})` : ''}`}
        aria-current={active ? 'page' : undefined}
        className={cx(
          'relative my-0.5 grid h-9 w-9 place-items-center rounded-md transition-colors duration-100',
          active ? 'bg-act-soft text-fg' : 'text-faint hover:bg-raised hover:text-fg',
          className,
        )}
      >
        {active && <span className="absolute -left-2 top-1.5 h-6 w-0.5 rounded-full bg-act" />}
        {children}
        {status && (
          <span
            className={cx(
              'absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full ring-2 ring-surface',
              status === 'up' && 'bg-ok',
              status === 'down' && 'bg-warn',
              status === 'checking' && 'bg-ghost',
            )}
          />
        )}
      </button>
      {open && (
        <div role="tooltip" className="pointer-events-none absolute left-[46px] top-1/2 z-50 -translate-y-1/2 animate-fade-in whitespace-nowrap rounded-md border border-line-strong bg-overlay px-2.5 py-1.5 shadow-xl">
          <div className="flex items-center gap-2 text-xs font-medium text-fg">
            {label}
            {shortcut && <span className="kbd">{shortcut}</span>}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-2xs text-faint">
            {category && <span>{category} ·</span>}
            <span className={cx(status === 'up' && 'text-ok', status === 'down' && 'text-warn')}>{detail}</span>
          </div>
        </div>
      )}
    </div>
  )
}
