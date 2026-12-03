import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  toast,
  useBreadcrumb,
  useRealtimeEvent,
  useRealtimeStatus,
  useRemoteParams,
  useRoom,
  useStoredState,
  useTrace,
  type BuswatchRemoteProps,
} from '@buswatch/shared-sdk'
import { ConfirmDialog, SettingsDialog } from '@buswatch/shared-sdk/ui'
import { matchesText, roleOf, telemetryApi, type GroupBy, type Receiver, type TelemetryItem, type TelemetryKind } from './api'
import { FiltersPanel } from './components/FiltersPanel'
import { InspectorPanel } from './components/InspectorPanel'
import { StreamPanel, type Correlation } from './components/StreamPanel'
import './index.css'

export default function App(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  const trace = useTrace()
  const connected = useRealtimeStatus()
  const [items, setItems] = useState<TelemetryItem[]>([])
  const [held, setHeld] = useState<TelemetryItem[]>([])
  const [live, setLive] = useState(true)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [receiver, setReceiver] = useState<Receiver>()
  const [receiverError, setReceiverError] = useState<string>()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [hiddenKinds, setHiddenKinds] = useStoredState<TelemetryKind[]>('buswatch.telemetry.hiddenKinds', ['metric'])
  const [hiddenSeverities, setHiddenSeverities] = useStoredState<number[]>('buswatch.telemetry.hiddenSeverities', [])
  const [hiddenRoles, setHiddenRoles] = useState<string[]>([])
  const [groupBy, setGroupBy] = useStoredState<GroupBy>('buswatch.telemetry.groupBy', 'none')
  const bufferSize = useRef(1000)
  const operationId = params.op || null

  useRoom('telemetry')

  const loadReceiver = useCallback(() => {
    telemetryApi
      .receiver()
      .then((next) => {
        setReceiver(next)
        setReceiverError(undefined)
        bufferSize.current = next.stats.bufferSize
      })
      .catch((failure: unknown) => setReceiverError(failure instanceof Error ? failure.message : String(failure)))
  }, [])

  const loadEvents = useCallback(() => {
    telemetryApi
      .events()
      .then(setItems)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    loadReceiver()
    loadEvents()
    const timer = window.setInterval(loadReceiver, 5000)
    return () => window.clearInterval(timer)
  }, [loadReceiver, loadEvents])

  // Tras una reconexión del Hub se recarga el buffer: pudo llegar telemetría mientras tanto.
  useEffect(() => {
    if (connected) loadEvents()
  }, [connected, loadEvents])

  const append = (incoming: TelemetryItem[]) => setItems((current) => [...current, ...incoming].slice(-bufferSize.current))

  // Los contadores del receptor se refrescan como mucho una vez por segundo mientras llegan lotes.
  const statsTimer = useRef<number | null>(null)
  const refreshStatsSoon = () => {
    if (statsTimer.current !== null) return
    statsTimer.current = window.setTimeout(() => {
      statsTimer.current = null
      loadReceiver()
    }, 1000)
  }
  useEffect(() => () => void (statsTimer.current !== null && window.clearTimeout(statsTimer.current)), [])

  useRealtimeEvent('telemetry:items', (event) => {
    refreshStatsSoon()
    const incoming = event.items as TelemetryItem[]
    if (live) append(incoming)
    else setHeld((current) => [...current, ...incoming].slice(-bufferSize.current))
    const exceptions = incoming.filter((item) => item.kind === 'exception')
    if (exceptions.length > 0) {
      const first = exceptions[0]
      toast.error(exceptions.length === 1 ? `Exception in ${roleOf(first)}` : `${exceptions.length} exceptions received`, {
        description: first.summary.slice(0, 160),
        action: {
          label: 'Inspect',
          onClick: () => {
            if (!live) resume()
            setSelectedId(first.id)
          },
        },
      })
    }
  })
  useRealtimeEvent('telemetry:cleared', () => {
    setItems([])
    setHeld([])
    setSelectedId(null)
    loadReceiver()
  })
  useRealtimeEvent('config:reloaded', (event) => event.module === 'telemetry' && loadReceiver())

  const resume = () => {
    setHeld((pending) => {
      if (pending.length) append(pending)
      return []
    })
    setLive(true)
  }

  // Correlación global: el Operation ID pegado en el shell (o enviado por otro módulo) activa el correlator.
  useEffect(() => {
    if (trace?.correlationId && trace.correlationId !== params.op) props.navigate({ ...params, op: trace.correlationId }, { replace: true })
    // Solo reacciona a cambios del trace global.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trace?.correlationId])

  const correlate = (id: string) => props.navigate({ ...params, op: id })
  const exitCorrelation = () => {
    const { op: _op, ...rest } = params
    props.navigate(rest, { replace: true })
  }

  const roles = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) counts.set(roleOf(item), (counts.get(roleOf(item)) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [items])

  // Los contadores de tipo y severidad cuentan lo que queda tras el filtro de servicio.
  const byRole = useMemo(() => items.filter((item) => !hiddenRoles.includes(roleOf(item))), [items, hiddenRoles])
  const kindCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const item of byRole) counts[item.kind] = (counts[item.kind] ?? 0) + 1
    return counts
  }, [byRole])
  const severityCounts = useMemo(() => {
    const counts = [0, 0, 0, 0, 0]
    for (const item of byRole) if (item.severity !== undefined && item.severity >= 0 && item.severity <= 4) counts[item.severity] += 1
    return counts
  }, [byRole])

  const textQuery = query.trim().toLowerCase()
  const visible = useMemo(() => {
    if (operationId) {
      // En modo correlator se muestran todos los saltos de la operación, en orden cronológico.
      return items.filter((item) => item.operationId === operationId && matchesText(item, textQuery)).sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    }
    return byRole
      .filter((item) => !hiddenKinds.includes(item.kind))
      .filter((item) => item.severity === undefined || !hiddenSeverities.includes(item.severity))
      .filter((item) => matchesText(item, textQuery))
      .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
  }, [items, byRole, operationId, hiddenKinds, hiddenSeverities, textQuery])

  const correlation = useMemo<Correlation | null>(() => {
    if (!operationId) return null
    const hops = items.filter((item) => item.operationId === operationId)
    if (hops.length === 0) return { operationId, hops: 0, services: 0, totalMs: 0, startedAt: new Date().toISOString() }
    const starts = hops.map((item) => Date.parse(item.time))
    const ends = hops.map((item) => Date.parse(item.time) + (item.durationMs ?? 0))
    const first = Math.min(...starts)
    return {
      operationId,
      hops: hops.length,
      services: new Set(hops.map(roleOf)).size,
      totalMs: Math.max(...ends) - first,
      startedAt: new Date(first).toISOString(),
    }
  }, [items, operationId])

  const selected = items.find((item) => item.id === selectedId) ?? null

  useBreadcrumb('telemetry', [operationId ? `Trace ${operationId.slice(0, 12)}` : 'Live stream', selected?.kind])

  const toggle = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value])

  const clear = async () => {
    try {
      const { removed } = await telemetryApi.clear()
      toast.success('Telemetry buffer cleared', { description: `${removed} item(s) removed` })
    } catch (failure) {
      toast.error('Could not clear the buffer', { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setConfirmClear(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full">
      <FiltersPanel
        receiver={receiver}
        receiverError={receiverError}
        connected={connected}
        roles={roles}
        hiddenRoles={hiddenRoles}
        onToggleRole={(role) => setHiddenRoles((current) => toggle(current, role))}
        onOnlyRole={(role) => setHiddenRoles(roles.map(([name]) => name).filter((name) => name !== role))}
        kindCounts={kindCounts}
        hiddenKinds={hiddenKinds}
        onToggleKind={(kind) => setHiddenKinds((current) => toggle(current, kind))}
        severityCounts={severityCounts}
        hiddenSeverities={hiddenSeverities}
        onToggleSeverity={(level) => setHiddenSeverities((current) => toggle(current, level))}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <StreamPanel
        items={visible}
        total={items.length}
        query={query}
        onQueryChange={setQuery}
        live={live}
        pending={held.length}
        onToggleLive={() => (live ? setLive(false) : resume())}
        onClear={() => setConfirmClear(true)}
        correlation={correlation}
        onCorrelate={correlate}
        onExitCorrelation={exitCorrelation}
        selectedId={selectedId}
        onSelect={setSelectedId}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
      />
      <InspectorPanel item={selected} onCorrelate={correlate} />
      <ConfirmDialog open={confirmClear} title="Clear telemetry" confirmLabel="Clear buffer" onCancel={() => setConfirmClear(false)} onConfirm={() => void clear()}>
        Remove the {items.length} buffered item(s) from the receiver? Everyone viewing Telemetry loses them too.
      </ConfirmDialog>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/telemetry"
        title="Telemetry settings"
        fields={{
          bufferSize: { label: 'Buffer size', hint: 'Items kept in memory; older ones are evicted.' },
          instrumentationKey: { label: 'Instrumentation key', hint: 'GUID placed in the connection string. Any value is accepted.' },
          publicBaseUrl: { label: 'Public base URL', hint: 'How apps reach this API, e.g. http://host.docker.internal:4000. Empty = the URL the browser uses.' },
        }}
      />
    </div>
  )
}
