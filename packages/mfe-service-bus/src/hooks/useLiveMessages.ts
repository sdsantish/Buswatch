import { useCallback, useEffect, useRef, useState } from 'react'
import { getRealtime, useRealtimeEvent, useRealtimeStatus, useRoom } from '@buswatch/shared-sdk'
import { serviceBusClient, targetKey, type PeekResult, type SubQueue, type Target } from '../services/serviceBusClient'

interface LiveState {
  key: string
  result?: PeekResult
  error?: string
  loading: boolean
}

/**
 * Lista de mensajes del destino seleccionado. En "live" el backend hace peek cada 3 s y los envía
 * por el Hub (sala "sb", evento sb:messages) usando el cliente Socket.IO único del SDK; en pausa se
 * detiene el polling del servidor y solo se actualiza con refresh().
 */
export function useLiveMessages(target: Target | null, subQueue: SubQueue, maxMessages: number, live: boolean) {
  useRoom('sb')
  const connected = useRealtimeStatus()
  const key = target ? `${targetKey(target)}|${subQueue}|${maxMessages}` : ''
  const [state, setState] = useState<LiveState>({ key: '', loading: false })
  const keyRef = useRef(key)
  keyRef.current = key

  useRealtimeEvent('sb:messages', (payload) => {
    if (payload.key !== keyRef.current) return
    setState({ key: payload.key, result: payload as unknown as PeekResult, loading: false, error: undefined })
  })
  // Sin cambios en el destino: el servidor solo confirma que sigue mirando (no reenvía la lista).
  useRealtimeEvent('sb:tick', (payload) => {
    if (payload.key !== keyRef.current) return
    setState((previous) =>
      previous.key === payload.key && previous.result
        ? { ...previous, error: undefined, result: { ...previous.result, fetchedAt: payload.fetchedAt, total: payload.total } }
        : previous,
    )
  })
  useRealtimeEvent('sb:stream-error', (payload) => {
    if (payload.key !== keyRef.current) return
    setState((previous) => ({ ...previous, key: payload.key, error: payload.message, loading: false }))
  })

  const refresh = useCallback(async () => {
    if (!target) return
    const requestKey = key
    setState((previous) => ({ ...previous, loading: true }))
    try {
      const result = await serviceBusClient.peek(target, subQueue, maxMessages)
      if (keyRef.current !== requestKey) return
      setState({ key: requestKey, result: { ...result, fetchedAt: new Date().toISOString() }, loading: false })
    } catch (error) {
      if (keyRef.current !== requestKey) return
      setState((previous) => ({
        ...previous,
        key: requestKey,
        error: error instanceof Error ? error.message : 'Unable to load messages',
        loading: false,
      }))
    }
    // key resume target/subQueue/maxMessages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    const realtime = getRealtime()
    if (!target) {
      realtime.emit('sb:unwatch', {})
      setState({ key: '', loading: false })
      return
    }
    setState((previous) => (previous.key === key ? previous : { key, loading: true }))
    if (!live) {
      realtime.emit('sb:unwatch', {})
      // En pausa, al cambiar de destino se carga una vez para no dejar la vista vacía.
      void refresh()
      return
    }
    // El watch se repite tras cada reconexión (el servidor pierde el estado del socket anterior).
    const watch = () => realtime.emit('sb:watch', { target, subQueue, maxMessages, key })
    if (realtime.connected) watch()
    realtime.socket.on('connect', watch)
    return () => {
      realtime.socket.off('connect', watch)
      realtime.emit('sb:unwatch', {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, live])

  const current = state.key === key ? state : { key, loading: !!target }
  return { result: current.result, error: current.error, loading: current.loading, connected, refresh }
}
