import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { Layers, Network, RefreshCw, Search, Settings2, Skull, X } from 'lucide-react'
import {
  hotConfigApi,
  toast,
  useBreadcrumb,
  useRemoteParams,
  useRealtimeEvent,
  useStoredState,
  useTrace,
  uuid,
  type BuswatchRemoteProps,
} from '@buswatch/shared-sdk'
import { ConfirmDialog, ErrorBanner, Pill, SettingsDialog, SpinUpButton, StatusDot, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import './index.css'
import {
  bodyAsText,
  serviceBusClient,
  paramsFromTarget,
  targetFromParams,
  targetKey,
  type Entity,
  type EntityStats,
  type Message,
  type ReadMode,
  type SubQueue,
  type Target,
  type TopologyKind,
} from './services/serviceBusClient'
import { EntityDialog, announceChange } from './components/EntityDialog'
import { useLiveMessages } from './hooks/useLiveMessages'
import { useArrivals } from './hooks/useArrivals'
import { Topology } from './components/Topology'
import { Inspector } from './components/Inspector'
import { MessageDetail, replayableProperties } from './components/MessageDetail'
import { EMPTY_DRAFT, Workbench, type Draft, type PropType } from './components/Workbench'

// Un QueryClient por remote: la caché de este módulo no se mezcla con la de otros MFEs.
const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } })
const configApi = hotConfigApi<{ livePollMs: number }>('/api/service-bus')

/** Contrato de Module Federation: ./App recibe BuswatchRemoteProps del shell. */
export default function App(props: BuswatchRemoteProps) {
  return (
    <QueryClientProvider client={queryClient}>
      <ServiceBusModule {...props} />
    </QueryClientProvider>
  )
}

function ServiceBusModule(props: BuswatchRemoteProps) {
  const queryClient = useQueryClient()
  const params = useRemoteParams(props)
  const trace = useTrace(props.trace)
  const searchRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [windowSize, setWindowSize] = useStoredState('buswatch.window', 100)
  const [live, setLive] = useStoredState('buswatch.live', true)
  const [draft, setDraft] = useStoredState<Draft>('buswatch.composer.draft', EMPTY_DRAFT)
  const [detail, setDetail] = useState<{ key: string; message: Message } | null>(null)
  const [purgeOpen, setPurgeOpen] = useState(false)
  const [purging, setPurging] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // Modo de lectura: no se persiste, para no reabrir el módulo consumiendo mensajes sin querer.
  const [readMode, setReadMode] = useState<ReadMode>('peek')
  const [received, setReceived] = useState<{ key: string; at: string; messages: Message[] } | null>(null)
  const [receiving, setReceiving] = useState(false)
  const [creating, setCreating] = useState<{ kind: TopologyKind; topic?: string } | null>(null)
  const [deleting, setDeleting] = useState<{ kind: TopologyKind; name: string; topic?: string } | null>(null)
  const [deletingBusy, setDeletingBusy] = useState(false)

  const entitiesQuery = useQuery({ queryKey: ['bus', 'entities'], queryFn: serviceBusClient.entities, refetchInterval: 30_000 })
  const statsQuery = useQuery({ queryKey: ['bus', 'stats'], queryFn: serviceBusClient.stats, refetchInterval: 10_000 })
  const health = useQuery({ queryKey: ['bus', 'health'], queryFn: serviceBusClient.health, refetchInterval: 30_000 })
  const hotConfig = useQuery({ queryKey: ['bus', 'config'], queryFn: configApi.get })
  const topologySource = useQuery({ queryKey: ['bus', 'topology'], queryFn: serviceBusClient.topology, refetchInterval: 30_000 })
  const pollMs = hotConfig.data?.config.livePollMs ?? 3000

  // Estado del emulador empujado por el backend al cambiar (sin esperar al próximo poll).
  useRealtimeEvent('sb:status', (event) => {
    queryClient.setQueryData(['bus', 'health'], event)
    if (event.status === 'up' && event.previous === 'down') {
      toast.success('Service Bus emulator is back', { description: 'AMQP pool recreated; reloading topology' })
      void queryClient.invalidateQueries({ queryKey: ['bus'] })
    } else if (event.status === 'down' && event.previous === 'up') {
      toast.warning('Service Bus emulator went offline', { description: event.detail })
    }
  })

  // El backend recreó su cliente con otra configuración: todo lo leído puede haber cambiado.
  useRealtimeEvent('config:reloaded', (event) => {
    if (event.module === 'service-bus') void queryClient.invalidateQueries({ queryKey: ['bus'] })
  })

  // Alguien (esta pestaña, otra o una app con el cliente de administración vía Buswatch) cambió la topología.
  useRealtimeEvent('sb:topology', () => {
    void queryClient.invalidateQueries({ queryKey: ['bus'] })
  })

  const entities = useMemo(() => entitiesQuery.data ?? [], [entitiesQuery.data])
  const statsMap = useMemo(() => new Map((statsQuery.data ?? []).map((item) => [targetKey(item), item])), [statsQuery.data])

  // La selección vive en los parámetros de deep-link (?topic=&subscription=&subqueue=dlq).
  const selected = targetFromParams(params)
  const subQueue: SubQueue = params.subqueue === 'dlq' ? 'deadLetter' : 'active'
  const selectedEntity = entities.find((entity) => entity.name === selected?.entityName && entity.type === selected.entityType)
  const subscription = selectedEntity?.subscriptions.find((sub) => sub.name === selected?.subscriptionName)
  const validSelection = selected && selectedEntity && (selected.entityType === 'queue' || subscription) ? selected : null
  const unknownSelection = entitiesQuery.isSuccess && !!selected && !validSelection

  useBreadcrumb('service-bus', [
    validSelection?.entityName,
    validSelection?.subscriptionName,
    validSelection && subQueue === 'deadLetter' && 'dead-letter',
  ])

  const effectiveLive = live && readMode === 'peek'
  const live$ = useLiveMessages(validSelection, subQueue, windowSize, effectiveLive)
  const viewKey = validSelection ? `${targetKey(validSelection)}|${subQueue}` : ''
  const arrivals = useArrivals(effectiveLive ? viewKey : '', live$.result?.messages)
  const receivedHere = received && received.key === viewKey ? received : null

  const receive = async (count: number) => {
    if (!validSelection) return
    setReceiving(true)
    try {
      const result = await serviceBusClient.receive(validSelection, subQueue, count)
      setReceived({ key: viewKey, at: new Date().toISOString(), messages: result.messages })
      setDetail(null)
      toast[result.received ? 'success' : 'info'](
        result.received ? `Received and deleted ${result.received} message${result.received === 1 ? '' : 's'}` : 'Nothing to receive',
      )
      void queryClient.invalidateQueries({ queryKey: ['bus', 'stats'] })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Receive failed')
    } finally {
      setReceiving(false)
    }
  }

  // Deep-link desde otro módulo: ?correlationId= / ?operationId= / ?filter= filtran los mensajes.
  const linkedFilter = params.correlationId ?? params.operationId ?? params.filter
  useEffect(() => {
    if (linkedFilter) setFilter(linkedFilter)
  }, [linkedFilter])

  // Rastreo global: el CorrelationId recibido se aplica como filtro de mensajes.
  const tracedId = trace?.correlationId
  const previousTrace = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (tracedId) setFilter(tracedId)
    else if (previousTrace.current) setFilter((current) => (current === previousTrace.current ? '' : current))
    previousTrace.current = tracedId
  }, [tracedId])

  const go = useCallback(
    (target: Target | null, nextSubQueue: SubQueue = 'active') => {
      setDetail(null)
      props.navigate(paramsFromTarget(target, nextSubQueue))
    },
    [props],
  )

  // "/" enfoca el filtro de topología cuando no se está escribiendo en otro campo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], .monaco-editor')
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        searchRef.current?.focus()
      } else if (event.key === 'Escape' && detail && !document.querySelector('[role="dialog"]')) {
        setDetail(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detail])

  const refreshAfterChange = () => {
    void live$.refresh()
    void queryClient.invalidateQueries({ queryKey: ['bus', 'stats'] })
  }

  const purge = async () => {
    if (!validSelection) return
    setPurging(true)
    try {
      const { removed } = await serviceBusClient.purge(validSelection, subQueue)
      toast.success(`Purged ${removed} message${removed === 1 ? '' : 's'}`, {
        description: subQueue === 'deadLetter' ? 'Dead-letter queue' : 'Active queue',
      })
      setDetail(null)
      refreshAfterChange()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Purge failed')
    } finally {
      setPurging(false)
      setPurgeOpen(false)
    }
  }

  const openInComposer = (message: Message) => {
    setDraft(() => ({
      body: bodyAsText(message),
      contentType: message.contentType ?? 'application/json',
      messageId: '',
      correlationId: message.correlationId ?? '',
      sessionId: message.sessionId ?? '',
      subject: message.subject ?? '',
      properties: Object.entries(replayableProperties(message) ?? {}).map(([key, value]) => ({
        id: uuid(),
        key,
        value: String(value),
        type: typeof value as PropType,
      })),
    }))
    setDetail(null)
    toast.success('Loaded into composer', { description: 'MessageId cleared so the copy is not dropped as a duplicate' })
  }

  const messages = live$.result?.messages ?? []
  const detailMessage = detail && detail.key === viewKey ? detail.message : null
  const inWindow = !!detailMessage && messages.some((message) => message.sequenceNumber === detailMessage.sequenceNumber)
  const messagesAhead = useMemo(() => {
    if (!detailMessage?.sequenceNumber) return { count: 0, atLeast: false }
    const seq = BigInt(detailMessage.sequenceNumber)
    const count = messages.filter((message) => message.sequenceNumber && BigInt(message.sequenceNumber) < seq).length
    return { count, atLeast: (live$.result?.total ?? 0) > messages.length }
  }, [detailMessage, messages, live$.result?.total])
  const purgeCount = live$.result?.total

  const confirmDelete = async () => {
    if (!deleting) return
    setDeletingBusy(true)
    try {
      const change = await serviceBusClient.deleteEntity(deleting.kind, deleting.name, deleting.topic)
      announceChange(change, 'deleted')
      // Si lo borrado era lo seleccionado, se vuelve al resumen del namespace.
      const removedSelection =
        selected &&
        ((deleting.kind === 'subscription' && selected.entityName === deleting.topic && selected.subscriptionName === deleting.name) ||
          (deleting.kind !== 'subscription' && selected.entityName === deleting.name))
      if (removedSelection) go(null)
      void queryClient.invalidateQueries({ queryKey: ['bus'] })
      setDeleting(null)
    } catch (failure) {
      toast.error(`Could not delete ${deleting.name}`, { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setDeletingBusy(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full">
      <SidePanel id="service-bus.main" side="left" defaultWidth={280} className="flex flex-col border-r border-line bg-surface">
        <div className="space-y-2 p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <span className="label">Topology</span>
              <span
                className={cx(
                  'flex items-center gap-1 rounded-full border px-1.5 text-[10px] leading-4',
                  health.data?.status === 'up' ? 'border-ok-line bg-ok-soft text-ok' : health.data ? 'border-danger-line bg-danger-soft text-[#FCA5A5]' : 'border-line text-faint',
                )}
                title={health.data ? `${health.data.detail} · ${health.data.latencyMs} ms` : 'Checking emulator health'}
              >
                <StatusDot status={health.data ? health.data.status : 'pending'} />
                {health.data?.status === 'up' ? 'Connected' : health.data ? 'Disconnected' : 'Checking'}
              </span>
            </span>
            <span className="flex">
              <button
                className="icon-btn h-6 w-6"
                onClick={() => void queryClient.invalidateQueries({ queryKey: ['bus'] })}
                title="Reload topology, counts and health"
                aria-label="Reload topology"
              >
                <RefreshCw size={13} className={cx((entitiesQuery.isFetching || statsQuery.isFetching) && 'animate-spin')} />
              </button>
              <button className="icon-btn h-6 w-6" onClick={() => go(null)} title="Namespace overview" aria-label="Namespace overview">
                <Network size={13} />
              </button>
              <button className="icon-btn h-6 w-6" onClick={() => setSettingsOpen(true)} title="Connection settings (applied without restart)" aria-label="Service Bus settings">
                <Settings2 size={13} />
              </button>
            </span>
          </div>
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setSearch('')
                  event.currentTarget.blur()
                }
              }}
              placeholder="Filter topics & subscriptions"
              className="input pl-7 pr-8"
              spellCheck={false}
            />
            <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
              {search ? (
                <button className="icon-btn h-5 w-5" onClick={() => setSearch('')} aria-label="Clear filter">
                  <X size={12} />
                </button>
              ) : (
                <span className="kbd">/</span>
              )}
            </span>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <Topology
            entities={entities}
            stats={statsMap}
            error={entitiesQuery.error?.message}
            loading={entitiesQuery.isPending}
            search={search}
            selected={validSelection}
            onSelect={(target) => go(target)}
            onCreate={health.data?.status === 'up' ? (kind, topic) => setCreating({ kind, topic }) : undefined}
            onDelete={health.data?.status === 'up' ? (kind, name, topic) => setDeleting({ kind, name, topic }) : undefined}
          />
          {topologySource.data?.source === 'config' && (
            <p className="mx-1 mt-2 rounded border border-warn-line bg-warn-soft px-2 py-1.5 text-[10px] leading-4 text-warn">
              The emulator management API is not answering: showing {topologySource.data.configPath}. Creating and deleting entities needs the emulator running.
            </p>
          )}
        </div>
        <footer className="space-y-2 border-t border-line px-4 py-2.5 text-2xs text-faint" title={health.data?.detail}>
          <div className="flex items-center gap-2">
            <StatusDot status={health.data ? health.data.status : 'pending'} />
            <span className="flex-1 truncate">Service Bus emulator</span>
            <span className="font-mono tabular-nums">
              {!health.data ? 'checking' : health.data.status === 'up' ? `${health.data.latencyMs} ms` : 'offline'}
            </span>
          </div>
          {health.data?.status === 'down' && (
            <SpinUpButton
              service="service-bus"
              label="Spin Up Emulator"
              ensure={serviceBusClient.ensureUp}
              room="sb"
              className="w-full"
              onReady={() => void queryClient.invalidateQueries({ queryKey: ['bus'] })}
            />
          )}
        </footer>
      </SidePanel>

      {validSelection ? (
        <>
          <Inspector
            target={validSelection}
            subscription={subscription}
            stats={statsMap.get(targetKey(validSelection))}
            subQueue={subQueue}
            onSubQueueChange={(next) => go(validSelection, next)}
            result={live$.result}
            error={live$.error}
            loading={live$.loading}
            live={effectiveLive}
            onLiveChange={(next) => {
              setLive(next)
              if (next) setReadMode('peek')
            }}
            connected={live$.connected}
            onRefresh={() => void live$.refresh()}
            windowSize={windowSize}
            onWindowSizeChange={setWindowSize}
            arrivals={arrivals}
            selectedSeq={detailMessage?.sequenceNumber}
            onSelectMessage={(message) => setDetail({ key: viewKey, message })}
            onPurge={() => setPurgeOpen(true)}
            filter={filter}
            onFilterChange={setFilter}
            tracedId={tracedId}
            pollMs={pollMs}
            readMode={readMode}
            onReadModeChange={(mode) => {
              setReadMode(mode)
              setDetail(null)
            }}
            onReceive={(count) => void receive(count)}
            receiving={receiving}
            received={receivedHere}
          />
          {detailMessage ? (
            <MessageDetail
              key={detailMessage.sequenceNumber}
              message={detailMessage}
              target={validSelection}
              subQueue={subQueue}
              inWindow={inWindow}
              messagesAhead={messagesAhead}
              onClose={() => setDetail(null)}
              onChanged={(removedSeq) => {
                if (removedSeq && removedSeq === detailMessage.sequenceNumber) setDetail(null)
                refreshAfterChange()
              }}
              onOpenInComposer={openInComposer}
            />
          ) : (
            <Workbench target={validSelection} entity={selectedEntity} draft={draft} setDraft={setDraft} onSent={refreshAfterChange} />
          )}
        </>
      ) : (
        <BusOverview
          entities={entities}
          stats={statsQuery.data}
          error={statsQuery.error?.message}
          unknownSelection={unknownSelection ? selected : null}
          onSelect={(target) => go(target)}
        />
      )}

      <EntityDialog
        kind={creating?.kind ?? null}
        topic={creating?.topic}
        onClose={() => setCreating(null)}
        onCreated={() => void queryClient.invalidateQueries({ queryKey: ['bus'] })}
      />
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting?.kind ?? ''}`}
        confirmLabel="Delete"
        busy={deletingBusy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      >
        Delete <span className="font-mono text-fg">{deleting?.kind === 'subscription' ? `${deleting.topic}/${deleting.name}` : deleting?.name}</span>
        {deleting?.kind === 'topic' ? ' with all its subscriptions' : ''} and every message in it? It is removed from the running emulator and from config.json.
      </ConfirmDialog>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/service-bus"
        title="Service Bus"
        fields={{
          connectionString: { label: 'Connection string', hint: 'A new ServiceBusClient is created on apply; in-flight operations finish on the old one.', secret: true },
          configPath: { label: 'Emulator config.json', hint: 'Topology (topics, subscriptions, sessions) is read from this file.' },
          healthUrl: { label: 'Health URL' },
          livePollMs: { label: 'Live tail interval (ms)', hint: 'How often the server peeks the watched entity; only changes are pushed.' },
          composeFile: { label: 'docker-compose file', hint: 'Used by Spin Up Emulator when the emulator containers do not exist yet.' },
          composeService: { label: 'Compose service', hint: 'Service to start (its depends_on brings SQL up too).' },
          countCap: { label: 'Count cap', hint: 'Max messages peeked to count a subqueue.' },
          sessionTimeoutMs: { label: 'Session accept timeout (ms)' },
        }}
      />

      <ConfirmDialog
        open={purgeOpen}
        title={`Purge ${subQueue === 'deadLetter' ? 'dead-letter' : 'active'} messages?`}
        confirmLabel={purgeCount !== undefined ? `Purge ${purgeCount} message${purgeCount === 1 ? '' : 's'}` : 'Purge'}
        busy={purging}
        onCancel={() => setPurgeOpen(false)}
        onConfirm={() => void purge()}
      >
        <p>
          Every message in the <strong className="text-fg">{subQueue === 'deadLetter' ? 'dead-letter' : 'active'}</strong> subqueue of{' '}
          <span className="font-mono text-fg">{validSelection?.subscriptionName ?? validSelection?.entityName}</span> is received and deleted.
          Other subscriptions keep their copies.
        </p>
        <p>This can’t be undone.</p>
      </ConfirmDialog>
    </div>
  )
}

/** Vista sin selección: totales reales de /stats y accesos directos a lo que tiene mensajes. */
function BusOverview({
  entities,
  stats,
  error,
  unknownSelection,
  onSelect,
}: {
  entities: Entity[]
  stats?: EntityStats[]
  error?: string
  unknownSelection: Target | null
  onSelect: (target: Target) => void
}) {
  const topics = entities.filter((entity) => entity.type === 'topic')
  const subscriptions = topics.reduce((sum, topic) => sum + topic.subscriptions.length, 0)
  const active = stats?.reduce((sum, item) => sum + (item.active ?? 0), 0)
  const deadLetter = stats?.reduce((sum, item) => sum + item.deadLetter, 0)
  const attention = (stats ?? [])
    .filter((item) => (item.active ?? 0) > 0 || item.deadLetter > 0)
    .sort((a, b) => b.deadLetter - a.deadLetter || (b.active ?? 0) - (a.active ?? 0))

  return (
    <main className="min-w-0 flex-1 overflow-y-auto bg-base">
      <div className="mx-auto max-w-[760px] px-8 py-12">
        <div className="label">Service Bus · sbemulatorns</div>
        <h1 className="mt-2 text-xl font-semibold">Namespace overview</h1>
        <p className="mt-1 text-xs text-faint">Counts come from peeking every subscription (nothing is consumed) and refresh every 10 s.</p>

        {unknownSelection && (
          <div className="mt-4">
            <ErrorBanner>
              The link points to <span className="font-mono">{unknownSelection.entityName}{unknownSelection.subscriptionName ? ` / ${unknownSelection.subscriptionName}` : ''}</span>, which is not in config.json.
            </ErrorBanner>
          </div>
        )}

        <div className="mt-6 grid grid-cols-4 gap-2">
          {[
            { label: 'Topics', value: topics.length, icon: <Layers size={13} /> },
            { label: 'Subscriptions', value: subscriptions, icon: <Network size={13} /> },
            { label: 'Active messages', value: active, tone: active ? 'text-ok' : '' },
            { label: 'Dead-letter', value: deadLetter, tone: deadLetter ? 'text-warn' : '', icon: <Skull size={13} /> },
          ].map((card) => (
            <div key={card.label} className="rounded-md border border-line bg-surface px-3 py-2.5">
              <div className="label flex items-center gap-1.5">{card.icon}{card.label}</div>
              <div className={`mt-1 font-mono text-xl font-medium tabular-nums ${card.tone ?? ''}`}>{card.value ?? '—'}</div>
            </div>
          ))}
        </div>

        {error && <div className="mt-4"><ErrorBanner>{error}</ErrorBanner></div>}

        <h2 className="label mt-8">Subscriptions with messages</h2>
        <div className="mt-2 overflow-hidden rounded-md border border-line">
          {!stats ? (
            <div className="h-20 animate-pulse bg-surface" />
          ) : attention.length === 0 ? (
            <p className="bg-surface px-4 py-5 text-center text-xs text-faint">Every subscription is empty. Select one on the left to publish a test message.</p>
          ) : (
            attention.map((item) => (
              <button
                key={targetKey(item)}
                onClick={() => onSelect(item)}
                className="flex h-10 w-full items-center gap-3 border-b border-line bg-surface px-4 text-left last:border-0 hover:bg-raised"
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                  <span className="text-faint">{item.entityName} / </span>
                  <span className="text-fg">{item.subscriptionName ?? item.entityName}</span>
                </span>
                {(item.active ?? 0) > 0 && <Pill tone="ok">{item.active}{item.activeCapped ? '+' : ''}</Pill>}
                {item.deadLetter > 0 && <Pill tone="warn">{item.deadLetter}{item.deadLetterCapped ? '+' : ''} DLQ</Pill>}
              </button>
            ))
          )}
        </div>
      </div>
    </main>
  )
}
