import { getBus } from './bus'
import type { RemoteId, ToastKind, ToastPayload } from './types'

type ToastOptions = Pick<ToastPayload, 'description' | 'action'>

/**
 * Notificaciones globales: se publican en el bus y las pinta el shell (o el harness standalone).
 * Los módulos no montan su propio <Toaster>.
 */
export function createToast(source?: RemoteId | 'shell') {
  const emit = (kind: ToastKind) => (title: string, options?: ToastOptions) =>
    getBus().emit('shell:toast', { kind, title, source, ...options })
  return {
    success: emit('success'),
    error: emit('error'),
    warning: emit('warning'),
    info: emit('info'),
  }
}

export const toast = createToast()
