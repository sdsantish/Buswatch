import { useEffect, useRef, useState, type HTMLAttributes, type PointerEvent as ReactPointerEvent } from 'react'
import { STORAGE_PREFIX, useStoredState } from '../storage'
import { cx } from './primitives'

const MIN_WIDTH = 200
const MAX_WIDTH = 960
/** Space always left to the rest of the module, so a panel never swallows the main area. */
const RESERVED = 360

function clamp(width: number, min: number, max: number) {
  const limit = typeof window === 'undefined' ? max : Math.min(max, Math.max(min, window.innerWidth - RESERVED))
  return Math.round(Math.min(limit, Math.max(min, width)))
}

export interface SidePanelProps extends HTMLAttributes<HTMLElement> {
  /** Key the width is remembered under (per browser). Panels sharing an id share their width. */
  id: string
  /** Side of the module the panel sits on: the drag handle goes on the opposite edge. */
  side: 'left' | 'right'
  defaultWidth: number
  minWidth?: number
  maxWidth?: number
}

/**
 * Side panel (an <aside>) whose width the user drags from its inner edge. The width persists under
 * buswatch.layout.panel.<id> (included in workspace export); double-clicking the handle restores the default.
 */
export function SidePanel({ id, side, defaultWidth, minWidth = MIN_WIDTH, maxWidth = MAX_WIDTH, className, children, ...rest }: SidePanelProps) {
  const [saved, setSaved] = useStoredState<number>(`${STORAGE_PREFIX}layout.panel.${id}`, defaultWidth)
  const [width, setWidth] = useState(() => clamp(saved, minWidth, maxWidth))
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; width: number } | null>(null)

  // Follows a workspace import (or another panel with the same id) while not dragging.
  useEffect(() => {
    if (!drag.current) setWidth(clamp(saved, minWidth, maxWidth))
  }, [saved, minWidth, maxWidth])

  useEffect(() => {
    const onResize = () => setWidth((current) => clamp(current, minWidth, maxWidth))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [minWidth, maxWidth])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, width }
    setDragging(true)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const delta = event.clientX - drag.current.x
    setWidth(clamp(drag.current.width + (side === 'left' ? delta : -delta), minWidth, maxWidth))
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current = null
    setDragging(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    setSaved(width)
  }

  const reset = () => {
    setSaved(defaultWidth)
    setWidth(clamp(defaultWidth, minWidth, maxWidth))
  }

  return (
    <div className="relative flex shrink-0" style={{ width }}>
      <aside {...rest} className={cx(className, 'min-w-0 flex-1')}>
        {children}
      </aside>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={minWidth}
        aria-valuemax={maxWidth}
        title="Drag to resize · double-click to reset"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={reset}
        className={cx(
          'group absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none select-none',
          side === 'left' ? '-right-1' : '-left-1',
        )}
      >
        <div
          className={cx(
            'mx-auto h-full w-px transition-colors',
            dragging ? 'bg-act' : 'bg-transparent group-hover:bg-act/60',
          )}
        />
      </div>
      {dragging && <div className="fixed inset-0 z-50 cursor-col-resize" />}
    </div>
  )
}
