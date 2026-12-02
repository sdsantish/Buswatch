import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Copy, Eraser, Maximize2, Minimize2, Pause, Play, ScrollText, Search } from 'lucide-react'
import { copyText, getRealtime, useRealtimeStatus, uuid } from '@buswatch/shared-sdk'
import { EmptyState, Highlight, cx } from '@buswatch/shared-sdk/ui'
import type { Replica } from '../api'

const MAX_LINES = 5000
const LEVELS = ['ERROR', 'WARN'] as const

interface Line {
  text: string
  stderr: boolean
}

/** docker logs --follow of one replica over the WebSocket Hub (container-apps:follow). */
export function LiveLogs({ replicas, replica, onReplica }: { replicas: Replica[]; replica: string | null; onReplica: (name: string) => void }) {
  const connected = useRealtimeStatus()
  const [lines, setLines] = useState<Line[]>([])
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState<(typeof LEVELS)[number] | null>(null)
  const [paused, setPaused] = useState(false)
  const [full, setFull] = useState(false)
  const [ended, setEnded] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const keyRef = useRef('')
  const boxRef = useRef<HTMLDivElement>(null)
  const current = replica && replicas.some((item) => item.name === replica) ? replica : replicas.find((item) => item.state === 'running')?.name ?? replicas[0]?.name ?? null
  const currentReplica = replicas.find((item) => item.name === current)
  // A restart or redeploy keeps the replica name but starts another container (or the same one again): follow it anew.
  const incarnation = currentReplica ? `${currentReplica.id}:${currentReplica.startedAt ?? ''}` : ''
  const running = currentReplica?.state === 'running'
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!current || !connected) return
    const realtime = getRealtime()
    const key = uuid()
    keyRef.current = key
    setLines([])
    setEnded(null)
    setError(null)
    const off = realtime.on('container-apps:log', (event) => {
      if (event.key !== keyRef.current) return
      if (event.lines.length) setLines((previous) => [...previous, ...event.lines.map((text) => ({ text: text.replace(/^\u0001/, ''), stderr: text.startsWith('\u0001') }))].slice(-MAX_LINES))
      if (event.ended) setEnded(`Stream ended (exit ${event.code ?? '?'}): the replica stopped or was removed.`)
    })
    realtime
      .request('container-apps:follow', { replica: current, tail: 500, key })
      .then((ack) => !ack.ok && setError(ack.error ?? 'Could not follow this replica'))
      .catch((failure: Error) => setError(failure.message))
    return () => {
      off()
      keyRef.current = ''
      realtime.emit('container-apps:unfollow', {})
    }
  }, [current, incarnation, attempt, connected])

  // The stream ends when the container stops; if the replica is (again) running, follow it after a moment.
  useEffect(() => {
    if (!ended || !running) return
    const timer = setTimeout(() => setAttempt((value) => value + 1), 3000)
    return () => clearTimeout(timer)
  }, [ended, running])

  const needle = (level ?? query).trim().toLowerCase()
  const visible = useMemo(() => (needle ? lines.filter((line) => line.text.toLowerCase().includes(needle)) : lines), [lines, needle])

  useEffect(() => {
    if (!paused) boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight })
  }, [visible.length, paused, full])

  useEffect(() => {
    if (!full) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setFull(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [full])

  if (!replicas.length) {
    return (
      <EmptyState icon={<ScrollText size={18} />} title="No replicas to follow">
        Scale the app above 0 to stream its logs.
      </EmptyState>
    )
  }

  const panel = (
    <div className={cx('flex min-h-0 flex-1 flex-col', full && 'rounded-md border border-line-strong bg-surface shadow-2xl')} onMouseDown={full ? (event) => event.stopPropagation() : undefined}>
      <div className="space-y-2 border-b border-line p-3">
        <select className="input h-8 font-mono text-[11px]" value={current ?? ''} onChange={(event) => onReplica(event.target.value)} aria-label="Replica">
          {replicas.map((item) => (
            <option key={item.id} value={item.name}>
              {item.name} · {item.status}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1">
          <div className="relative flex-1">
            <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint" />
            <input className="input h-7 pl-7" placeholder="Filter lines" value={query} onChange={(event) => (setQuery(event.target.value), setLevel(null))} />
          </div>
          {LEVELS.map((item) => (
            <button key={item} className={cx('btn h-7 px-2 font-mono text-[10px]', level === item && (item === 'ERROR' ? 'border-danger-line text-[#FCA5A5]' : 'border-warn-line text-warn'))} onClick={() => setLevel((value) => (value === item ? null : item))}>
              {item}
            </button>
          ))}
          <button className="icon-btn h-7 w-7" onClick={() => setPaused((value) => !value)} title={paused ? 'Resume auto-scroll' : 'Pause auto-scroll'} aria-label={paused ? 'Resume auto-scroll' : 'Pause auto-scroll'}>
            {paused ? <Play size={12} /> : <Pause size={12} />}
          </button>
          <button className="icon-btn h-7 w-7" onClick={() => void copyText(visible.map((line) => line.text).join('\n'), `${visible.length} lines copied`)} title="Copy logs" aria-label="Copy logs">
            <Copy size={12} />
          </button>
          <button className="icon-btn h-7 w-7" onClick={() => setLines([])} title="Clear" aria-label="Clear logs">
            <Eraser size={12} />
          </button>
          <button className="icon-btn h-7 w-7" onClick={() => setFull((value) => !value)} title={full ? 'Exit full screen (Esc)' : 'Full screen (Esc to close)'} aria-label={full ? 'Exit full screen' : 'Open console full screen'}>
            {full ? <Minimize2 size={12} /> : <Maximize2 size={11} />}
          </button>
        </div>
      </div>
      <div ref={boxRef} className={cx('min-h-0 flex-1 overflow-auto bg-[#06080B] px-3 py-2 font-mono', full ? 'text-xs leading-[18px]' : 'text-[11px] leading-[17px]')}>
        {!connected && <p className="text-warn">Reconnecting to the WebSocket Hub…</p>}
        {error && <p className="text-[#FCA5A5]">{error}</p>}
        {visible.length === 0 && !error && connected && <p className="text-faint">{lines.length ? 'No lines match the filter.' : 'Waiting for output…'}</p>}
        {visible.map((line, index) => {
          const space = line.text.indexOf(' ')
          const stamp = /^\d{4}-\d{2}-\d{2}T/.test(line.text) ? line.text.slice(11, 19) : ''
          const text = stamp ? line.text.slice(space + 1) : line.text
          const tone = /\b(ERROR|FATAL|Exception)\b/i.test(text) ? 'text-[#FCA5A5]' : /\bWARN(ING)?\b/i.test(text) ? 'text-warn' : 'text-muted'
          return (
            <div key={index} className="whitespace-pre-wrap break-all">
              {stamp && <span className="mr-2 text-ghost">{stamp}</span>}
              <span className={tone}>
                <Highlight text={text} query={needle} />
              </span>
            </div>
          )
        })}
        {ended && (
          <p className="mt-1 text-faint">
            {ended} {running ? 'Reconnecting…' : ''}
            <button className="ml-2 text-[#93C5FD] hover:underline" onClick={() => setAttempt((value) => value + 1)}>
              Reconnect now
            </button>
          </p>
        )}
      </div>
    </div>
  )

  // Full screen keeps the same component (and its stream and lines): only where it renders changes.
  if (!full) return panel
  return (
    <>
      <div className="flex min-h-0 flex-1 items-center justify-center text-[11px] text-faint">Console open in full screen.</div>
      {createPortal(
        <div className="fixed inset-0 z-50 flex animate-fade-in flex-col bg-black/70 p-6 backdrop-blur-[2px]" onMouseDown={() => setFull(false)}>
          {panel}
        </div>,
        document.body,
      )}
    </>
  )
}
