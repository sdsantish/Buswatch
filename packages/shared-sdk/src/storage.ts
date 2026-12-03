import { useCallback, useEffect, useState } from 'react'
import { getBus } from './bus'

/** Todas las claves persistidas de Buswatch llevan este prefijo (el workspace exporta solo estas). */
export const STORAGE_PREFIX = 'buswatch.'

/** localStorage puede no estar disponible (modo privado, datos bloqueados): todo va en try/catch. */
export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeStored(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Sin almacenamiento: el valor vive solo en memoria.
  }
}

/**
 * Estado persistido en localStorage. Se relee cuando se importa un workspace, para que los
 * módulos montados reflejen la configuración importada sin recargar la página.
 */
export function useStoredState<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readStored(key, fallback))

  useEffect(
    () =>
      getBus().on('workspace:imported', ({ keys }) => {
        if (keys.includes(key)) setValue(readStored(key, fallback))
      }),
    // fallback es un valor inicial; no debe re-suscribir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  )

  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      setValue((previous) => {
        const resolved = typeof next === 'function' ? (next as (previous: T) => T)(previous) : next
        writeStored(key, resolved)
        return resolved
      })
    },
    [key],
  )
  return [value, update] as const
}
