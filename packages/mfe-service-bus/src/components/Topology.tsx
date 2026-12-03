import { useMemo, useState } from 'react'
import { ChevronRight, KeyRound, Layers, Mailbox, Plus, Trash2 } from 'lucide-react'
import { targetKey, type Entity, type EntityStats, type Target, type TopologyKind } from '../services/serviceBusClient'
import { Highlight } from '@buswatch/shared-sdk/ui'
import { cx, ErrorBanner, Pill } from '@buswatch/shared-sdk/ui'

export function Topology({
  entities,
  stats,
  error,
  loading,
  search,
  selected,
  onSelect,
  onCreate,
  onDelete,
}: {
  entities: Entity[]
  stats: Map<string, EntityStats>
  error?: string
  loading: boolean
  search: string
  selected: Target | null
  onSelect: (target: Target) => void
  /** Crear y borrar entidades en caliente (sin estas props el árbol es de solo lectura). */
  onCreate?: (kind: TopologyKind, topic?: string) => void
  onDelete?: (kind: TopologyKind, name: string, topic?: string) => void
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const query = search.trim().toLowerCase()

  const { queues, topics } = useMemo(() => {
    const matches = (name: string) => !query || name.toLowerCase().includes(query)
    const visible = entities.flatMap((entity) => {
      if (entity.type === 'queue') return matches(entity.name) ? [{ entity, subscriptions: [] as Entity['subscriptions'] }] : []
      // Un topic que coincide muestra todas sus suscripciones; si no, solo las que coinciden.
      const subscriptions = matches(entity.name) ? entity.subscriptions : entity.subscriptions.filter((sub) => matches(sub.name))
      return matches(entity.name) || subscriptions.length ? [{ entity, subscriptions }] : []
    })
    return {
      queues: visible.filter((item) => item.entity.type === 'queue'),
      topics: visible.filter((item) => item.entity.type === 'topic'),
    }
  }, [entities, query])

  const toggle = (name: string) =>
    setCollapsed((previous) => {
      const next = new Set(previous)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  if (error) return <div className="px-1 pt-2"><ErrorBanner>{error}</ErrorBanner></div>
  if (loading) return <SkeletonTree />
  if (query && !queues.length && !topics.length) {
    return <p className="px-3 py-4 text-xs text-faint">Nothing matches “{search}”.</p>
  }

  return (
    <nav className="space-y-3 pt-1" aria-label="Service Bus topology">
      {(queues.length > 0 || !query) && (
        <Group label="Queues" count={queues.length} onAdd={onCreate && (() => onCreate('queue'))} addLabel="New queue">
          {queues.length === 0 && <p className="px-2 pb-1 text-[11px] text-faint">No queues.</p>}
          {queues.map(({ entity }) => {
            const target: Target = { entityType: 'queue', entityName: entity.name }
            return (
              <Row
                key={entity.name}
                depth={0}
                icon={<Mailbox size={13} />}
                name={entity.name}
                query={query}
                active={isSelected(selected, target)}
                stats={stats.get(targetKey(target))}
                session={entity.requiresSession}
                onClick={() => onSelect(target)}
                onDelete={onDelete && (() => onDelete('queue', entity.name))}
              />
            )
          })}
        </Group>
      )}
      {(topics.length > 0 || !query) && (
        <Group label="Topics" count={topics.length} onAdd={onCreate && (() => onCreate('topic'))} addLabel="New topic">
          {topics.length === 0 && <p className="px-2 pb-1 text-[11px] text-faint">No topics.</p>}
          {topics.map(({ entity, subscriptions }) => {
            const open = query.length > 0 || !collapsed.has(entity.name)
            return (
              <div key={entity.name}>
                <div className="group flex h-7 w-full items-center rounded text-faint transition-colors duration-100 hover:bg-raised hover:text-muted">
                  <button className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left" onClick={() => toggle(entity.name)} aria-expanded={open} title={entity.name}>
                    <ChevronRight size={12} className={cx('shrink-0 transition-transform duration-150', open && 'rotate-90')} />
                    <Layers size={13} className="shrink-0 text-[#A78BFA]" />
                    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted group-hover:text-fg">
                      <Highlight text={entity.name} query={query} />
                    </span>
                  </button>
                  {onCreate && (
                    <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => onCreate('subscription', entity.name)} title={`New subscription on ${entity.name}`} aria-label={`New subscription on ${entity.name}`}>
                      <Plus size={11} />
                    </button>
                  )}
                  {onDelete && (
                    <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => onDelete('topic', entity.name)} title={`Delete topic ${entity.name}`} aria-label={`Delete topic ${entity.name}`}>
                      <Trash2 size={11} />
                    </button>
                  )}
                  <span className="w-5 shrink-0 pr-1.5 text-right font-mono text-[10px] text-ghost">{entity.subscriptions.length}</span>
                </div>
                {open &&
                  subscriptions.map((sub) => {
                    const target: Target = { entityType: 'topic', entityName: entity.name, subscriptionName: sub.name }
                    return (
                      <Row
                        key={sub.name}
                        depth={1}
                        name={sub.name}
                        query={query}
                        active={isSelected(selected, target)}
                        stats={stats.get(targetKey(target))}
                        session={sub.requiresSession}
                        onClick={() => onSelect(target)}
                        onDelete={onDelete && (() => onDelete('subscription', sub.name, entity.name))}
                      />
                    )
                  })}
              </div>
            )
          })}
        </Group>
      )}
    </nav>
  )
}

function isSelected(selected: Target | null, target: Target) {
  return !!selected && targetKey(selected) === targetKey(target)
}

function Group({ label, count, children, onAdd, addLabel }: { label: string; count: number; children: React.ReactNode; onAdd?: () => void; addLabel?: string }) {
  return (
    <section>
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="label">{label}</span>
        <span className="flex items-center gap-1">
          <span className="font-mono text-[10px] text-ghost">{count}</span>
          {onAdd && (
            <button className="icon-btn h-5 w-5" onClick={onAdd} title={addLabel} aria-label={addLabel}>
              <Plus size={12} />
            </button>
          )}
        </span>
      </div>
      {children}
    </section>
  )
}

function Row({
  depth,
  icon,
  name,
  query,
  active,
  stats,
  session,
  onClick,
  onDelete,
}: {
  depth: 0 | 1
  icon?: React.ReactNode
  name: string
  query: string
  active: boolean
  stats?: EntityStats
  session: boolean
  onClick: () => void
  onDelete?: () => void
}) {
  return (
    <div className={cx('group relative flex h-7 w-full items-center rounded pr-1.5 transition-colors duration-100', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}>
      <button
        onClick={onClick}
        title={name}
        aria-current={active ? 'true' : undefined}
        className={cx('flex h-full min-w-0 flex-1 items-center gap-1.5 text-left', depth === 1 ? 'pl-[30px]' : 'pl-1.5')}
      >
      {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
      {depth === 1 && <span className="absolute left-[15px] top-0 h-full w-px bg-line" />}
      {icon && <span className="shrink-0 text-faint">{icon}</span>}
      <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
        <Highlight text={name} query={query} />
      </span>
      {session && (
        <span title="Session-enabled: requires SessionId" className="shrink-0 text-ghost">
          <KeyRound size={11} />
        </span>
      )}
        <Counters stats={stats} />
      </button>
      {onDelete && (
        <button className="icon-btn ml-0.5 h-5 w-5 shrink-0 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={onDelete} title={`Delete ${name}`} aria-label={`Delete ${name}`}>
          <Trash2 size={11} />
        </button>
      )}
    </div>
  )
}

function Counters({ stats }: { stats?: EntityStats }) {
  if (!stats) return <span className="h-[18px] w-6 shrink-0 animate-pulse rounded-full bg-raised" />
  if (stats.error) return <Pill tone="danger" title={stats.error}>err</Pill>
  const active = stats.active
  return (
    <span className="flex shrink-0 items-center gap-1">
      <Pill
        tone={active ? 'ok' : 'neutral'}
        quiet={active === 0}
        title={`${active ?? '?'}${stats.activeCapped ? '+' : ''} active messages`}
      >
        {active ?? '?'}
        {stats.activeCapped ? '+' : ''}
      </Pill>
      {stats.deadLetter > 0 && (
        <Pill tone="warn" title={`${stats.deadLetter}${stats.deadLetterCapped ? '+' : ''} messages in dead-letter`}>
          {stats.deadLetter}
          {stats.deadLetterCapped ? '+' : ''} DLQ
        </Pill>
      )}
    </span>
  )
}

function SkeletonTree() {
  return (
    <div className="space-y-1.5 px-2 pt-2">
      {[70, 55, 62, 48, 66, 52].map((width, index) => (
        <div key={index} className="h-4 animate-pulse rounded bg-raised" style={{ width: `${width}%`, marginLeft: index % 3 ? 22 : 0 }} />
      ))}
    </div>
  )
}
