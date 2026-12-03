import { useEffect, useRef, useState } from 'react'
import type { Message } from '../services/serviceBusClient'

interface Tracker {
  maxSeq: bigint
  arrivals: number[]
}

const WINDOW_MS = 60_000

/**
 * El emulador no expone métricas de throughput: se calcula en el cliente a partir de los
 * números de secuencia nuevos que aparecen entre un poll y el siguiente. La primera lectura de
 * cada destino fija la línea base y no cuenta como llegada.
 */
export function useArrivals(key: string, messages: Message[] | undefined) {
  const trackers = useRef(new Map<string, Tracker>())
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [, force] = useState(0)

  useEffect(() => {
    if (!key || !messages) return
    const seqs = messages.flatMap((message) => (message.sequenceNumber ? [BigInt(message.sequenceNumber)] : []))
    const maxNow = seqs.reduce((max, seq) => (seq > max ? seq : max), 0n)
    const tracker = trackers.current.get(key)
    if (!tracker) {
      trackers.current.set(key, { maxSeq: maxNow, arrivals: [] })
      setFresh(new Set())
      return
    }
    const newSeqs = seqs.filter((seq) => seq > tracker.maxSeq)
    if (newSeqs.length > 0) {
      const now = Date.now()
      newSeqs.forEach(() => tracker.arrivals.push(now))
      tracker.maxSeq = maxNow
      setFresh(new Set(newSeqs.map(String)))
    } else {
      setFresh((previous) => (previous.size ? new Set() : previous))
    }
  }, [key, messages])

  // Re-render periódico para que la tasa decaiga aunque no haya polls nuevos.
  useEffect(() => {
    const timer = window.setInterval(() => force((value) => value + 1), 5000)
    return () => window.clearInterval(timer)
  }, [])

  const tracker = trackers.current.get(key)
  const now = Date.now()
  const perMinute = tracker ? tracker.arrivals.filter((time) => now - time <= WINDOW_MS).length : 0
  return { perMinute, total: tracker?.arrivals.length ?? 0, fresh, tracking: !!tracker }
}
