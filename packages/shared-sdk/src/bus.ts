import type { BuswatchEventBus, BuswatchEvents, BuswatchEventType, BuswatchHandler } from './types'

declare global {
  interface Window {
    __BUSWATCH_BUS__?: BuswatchEventBus
  }
}

export function createEventBus(): BuswatchEventBus {
  const handlers = new Map<BuswatchEventType, Set<(payload: unknown) => void>>()
  const lastPayload = new Map<BuswatchEventType, unknown>()

  return {
    emit(type, payload) {
      lastPayload.set(type, payload)
      // Copia: un handler puede desuscribirse durante el recorrido.
      for (const handler of [...(handlers.get(type) ?? [])]) {
        try {
          handler(payload)
        } catch (error) {
          console.error(`[buswatch-bus] handler for "${type}" failed`, error)
        }
      }
    },
    on<K extends BuswatchEventType>(type: K, handler: BuswatchHandler<K>) {
      const set = handlers.get(type) ?? new Set()
      set.add(handler as (payload: unknown) => void)
      handlers.set(type, set)
      return () => {
        set.delete(handler as (payload: unknown) => void)
      }
    },
    last<K extends BuswatchEventType>(type: K) {
      return lastPayload.get(type) as BuswatchEvents[K] | undefined
    },
  }
}

/**
 * Bus global de la ventana. Se guarda en window.__BUSWATCH_BUS__ para que el shell y todos los
 * remotes compartan la misma instancia aunque cada bundle traiga su propia copia del SDK.
 */
export function getBus(): BuswatchEventBus {
  if (typeof window === 'undefined') return createEventBus()
  window.__BUSWATCH_BUS__ ??= createEventBus()
  return window.__BUSWATCH_BUS__
}
