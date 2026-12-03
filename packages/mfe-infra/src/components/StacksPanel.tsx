import { Boxes, Cpu, Layers, MemoryStick, Settings2 } from 'lucide-react'
import { formatBytes } from '@buswatch/shared-sdk'
import { Pill, StatusDot, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { STANDALONE, isRunning, type Container, type Daemon, type StateFilter, type Stats } from '../api'

export function StacksPanel({
  daemon,
  containers,
  stats,
  stack,
  onStack,
  stateFilter,
  onStateFilter,
  onOpenSettings,
}: {
  daemon?: Daemon
  containers: Container[]
  stats: Stats[]
  stack: string | null
  onStack: (stack: string | null) => void
  stateFilter: StateFilter
  onStateFilter: (filter: StateFilter) => void
  onOpenSettings: () => void
}) {
  const running = containers.filter(isRunning).length
  const memory = stats.reduce((sum, item) => sum + item.memoryBytes, 0)
  const cpu = stats.reduce((sum, item) => sum + item.cpuPercent, 0)
  const stacks = new Map<string, Container[]>()
  for (const container of containers) {
    const key = container.stack ?? STANDALONE
    stacks.set(key, [...(stacks.get(key) ?? []), container])
  }
  const ordered = [...stacks.entries()].sort(([a, listA], [b, listB]) => {
    if (a === STANDALONE) return 1
    if (b === STANDALONE) return -1
    return listB.filter(isRunning).length - listA.filter(isRunning).length || a.localeCompare(b)
  })

  const item = (key: string | null, label: string, list: Container[]) => {
    const active = stack === key
    const up = list.filter(isRunning).length
    return (
      <button
        key={key ?? 'all'}
        onClick={() => onStack(key)}
        className={cx('relative flex h-7 w-full items-center gap-2 rounded px-2 text-left', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}
      >
        {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
        {key === null ? <Boxes size={12} className="shrink-0 text-faint" /> : <Layers size={12} className="shrink-0 text-faint" />}
        <span className={cx('min-w-0 flex-1 truncate text-xs', key !== null && key !== STANDALONE && 'font-mono')}>{label}</span>
        {up > 0 && <span className="font-mono text-[10px] text-ok">{up}↑</span>}
        <Pill quiet>{list.length}</Pill>
      </button>
    )
  }

  return (
    <SidePanel id="infra.StacksPanel" side="left" defaultWidth={252} className="flex flex-col border-r border-line bg-surface">
      <div className="space-y-2 border-b border-line p-3">
        <div className="flex items-center justify-between">
          <span
            className={cx(
              'flex items-center gap-1 rounded-full border px-1.5 text-[10px] leading-4',
              daemon?.reachable ? 'border-ok-line bg-ok-soft text-ok' : daemon ? 'border-danger-line bg-danger-soft text-[#FCA5A5]' : 'border-line text-faint',
            )}
            title={daemon?.error ?? (daemon ? `Docker ${daemon.version} via ${daemon.transport === 'api' ? daemon.endpoint : 'docker CLI'}` : 'Checking')}
          >
            <StatusDot status={daemon ? (daemon.reachable ? 'up' : 'down') : 'pending'} />
            {daemon?.reachable ? `Docker ${daemon.version}` : daemon ? 'Docker offline' : 'Checking'}
          </span>
          <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Docker settings (applied without restart)" aria-label="Infra settings">
            <Settings2 size={13} />
          </button>
        </div>
        {daemon?.reachable && (
          <p className="font-mono text-[10px] text-faint" title={daemon.transport === 'cli' ? 'The Docker API is not reachable from this process; the docker CLI talks to the same daemon.' : daemon.endpoint}>
            via {daemon.transport === 'api' ? daemon.endpoint : 'docker CLI'}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded border border-line bg-base p-2">
            <Cpu size={12} className="mb-1 text-ok" />
            <p className="font-mono text-base leading-5 text-fg">
              {running}
              <span className="text-faint"> / {containers.length}</span>
            </p>
            <p className="text-[10px] text-faint">running · {cpu.toFixed(1)}% CPU</p>
          </div>
          <div className="rounded border border-line bg-base p-2">
            <MemoryStick size={12} className="mb-1 text-[#93C5FD]" />
            <p className="font-mono text-base leading-5 text-fg">{formatBytes(memory)}</p>
            <p className="text-[10px] text-faint">RAM of running</p>
          </div>
        </div>
        <div className="flex gap-1">
          {(['all', 'running', 'stopped'] as const).map((value) => (
            <button key={value} onClick={() => onStateFilter(value)} className={cx('h-6 rounded-full border px-2.5 text-[11px] capitalize', stateFilter === value ? 'border-act-line bg-act-soft text-fg' : 'border-line text-faint hover:text-fg')}>
              {value}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <div className="mb-1 px-2 label">Stacks</div>
        {item(null, 'All stacks', containers)}
        {ordered.map(([key, list]) => item(key, key === STANDALONE ? 'Standalone' : key, list))}
      </div>
    </SidePanel>
  )
}
