import { useEffect, type ReactNode } from 'react'
import { toast as sonner, Toaster } from 'sonner'
import { getBus } from '../bus'
import type { ToastPayload } from '../types'

export { SettingsDialog, SpinUpButton, type SettingsField } from './backend'
export { SidePanel, type SidePanelProps } from './resizable'
export { ConfirmDialog, EmptyState, ErrorBanner, Pill, StatusDot, cx, defineMonacoTheme, monacoBaseOptions } from './primitives'

/** Resalta la coincidencia de un filtro dentro de un nombre técnico. */
export function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>
  const index = text.toLowerCase().indexOf(query.toLowerCase())
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded-sm bg-act-soft px-px text-[#BFDBFE]">{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  )
}

function showToast(payload: ToastPayload) {
  const options = { description: payload.description, action: payload.action }
  switch (payload.kind) {
    case 'success':
      return sonner.success(payload.title, options)
    case 'error':
      return sonner.error(payload.title, options)
    case 'warning':
      return sonner.warning(payload.title, options)
    default:
      return sonner.info(payload.title, options)
  }
}

/** Único <Toaster> de la página: pinta los toasts que cualquier módulo publica en el bus. */
export function BusToaster() {
  useEffect(() => getBus().on('shell:toast', showToast), [])
  return <Toaster theme="dark" position="bottom-right" richColors closeButton toastOptions={{ className: 'font-sans text-xs' }} />
}

/**
 * Marco para correr un remote sin shell: aporta el Toaster y una franja que recuerda que se está
 * en modo foco. El contenido ocupa el resto de la ventana.
 */
export function StandaloneHarness({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <BusToaster />
      <div className="flex h-7 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 text-2xs text-faint">
        <span className="h-1.5 w-1.5 rounded-full bg-warn" />
        <span>
          <span className="text-muted">{title}</span> running standalone — open the shell on <span className="font-mono text-muted">:5173</span> for
          navigation, palette and cross-module tracing
        </span>
      </div>
      <div className="flex min-h-0 flex-1">{children}</div>
    </div>
  )
}
