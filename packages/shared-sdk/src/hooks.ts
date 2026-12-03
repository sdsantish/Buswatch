import { useEffect, useState } from 'react'
import { getBus } from './bus'
import type { BuswatchRemoteProps, RemoteId, TraceContext } from './types'

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])
  return now
}

/** Rastreo global vigente: arranca con el de las props y sigue los eventos del bus. */
export function useTrace(initial: TraceContext | null = getBus().last('trace:correlate') ?? null) {
  const [trace, setTrace] = useState<TraceContext | null>(initial)
  useEffect(() => {
    const bus = getBus()
    const offSet = bus.on('trace:correlate', setTrace)
    const offClear = bus.on('trace:clear', () => setTrace(null))
    return () => {
      offSet()
      offClear()
    }
  }, [])
  return trace
}

/** Publica el breadcrumb del módulo mientras esté montado. */
export function useBreadcrumb(moduleId: RemoteId, items: Array<string | undefined | null | false>) {
  const clean = items.filter((item): item is string => typeof item === 'string' && item.length > 0)
  const key = clean.join('\u0000')
  useEffect(() => {
    getBus().emit('shell:breadcrumb', { module: moduleId, items: clean })
    // key resume el contenido de items.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleId, key])
}

/** Parámetros de deep-link: los iniciales de las props más los que el shell empuje después. */
export function useRemoteParams(props: Pick<BuswatchRemoteProps, 'moduleId' | 'params'>) {
  const [params, setParams] = useState(props.params)
  useEffect(() => setParams(props.params), [props.params])
  useEffect(
    () =>
      getBus().on('shell:params', (event) => {
        if (event.module === props.moduleId) setParams(event.params)
      }),
    [props.moduleId],
  )
  return params
}
