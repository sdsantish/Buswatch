import { useState, useMemo } from 'react'
import { Search, RotateCw, Play, Square } from 'lucide-react'
import type { DockerContainer, ContainerStats } from '../services/infra-admin.service.js'

interface ControlPanelProps {
  containers: DockerContainer[]
  selectedContainer: DockerContainer | null
  onContainerSelect: (container: DockerContainer) => void
  onAction: (id: string, action: 'start' | 'stop' | 'restart') => Promise<void>
  statsMap: Map<string, ContainerStats>
  isLoading: boolean
  selectedStack: string | null
  stateFilter: string
}

const stateColors = {
  running: 'bg-emerald-500',
  exited: 'bg-slate-500',
  restarting: 'bg-amber-500',
  paused: 'bg-cyan-500',
  dead: 'bg-red-500',
}

export function ControlPanel({
  containers,
  selectedContainer,
  onContainerSelect,
  onAction,
  statsMap,
  isLoading,
  selectedStack,
  stateFilter,
}: ControlPanelProps) {
  const [searchText, setSearchText] = useState('')
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const filteredContainers = useMemo(() => {
    return containers.filter((c) => {
      const matchStack = !selectedStack || c.compose_project === selectedStack
      const matchState = !stateFilter || c.state === stateFilter
      const matchSearch =
        !searchText ||
        c.name.toLowerCase().includes(searchText.toLowerCase()) ||
        c.image.toLowerCase().includes(searchText.toLowerCase()) ||
        c.ports.some((p) => p.host.toString().includes(searchText))
      return matchStack && matchState && matchSearch
    })
  }, [containers, selectedStack, stateFilter, searchText])

  const handleAction = async (id: string, action: 'start' | 'stop' | 'restart') => {
    setActionLoading(`${id}:${action}`)
    try {
      await onAction(id, action)
    } finally {
      setActionLoading(null)
    }
  }

  return (
    <div className="border-r border-white/8 bg-black h-full overflow-y-auto p-4 w-full">
      {/* Search Bar */}
      <div className="mb-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            type="text"
            placeholder="Search by name, image or port..."
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            className="w-full pl-10 pr-4 py-2 rounded-lg bg-slate-900/50 border border-white/8 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/20"
          />
        </div>
      </div>

      {/* Containers Grid */}
      <div className="space-y-3">
        {isLoading && (
          <div className="text-center py-8 text-slate-400 text-sm">Loading containers...</div>
        )}

        {!isLoading && filteredContainers.length === 0 && (
          <div className="text-center py-8 text-slate-400 text-sm">No containers found</div>
        )}

        {filteredContainers.map((container) => {
          const stats = statsMap.get(container.id)
          const isSelected = selectedContainer?.id === container.id
          const stateColor = stateColors[container.state as keyof typeof stateColors]

          return (
            <button
              key={container.id}
              onClick={() => onContainerSelect(container)}
              className={`w-full text-left p-3 rounded-lg border transition-all ${
                isSelected
                  ? 'bg-slate-800/60 border-emerald-500/50 ring-1 ring-emerald-500/20'
                  : 'bg-slate-900/30 border-white/8 hover:border-emerald-500/20'
              }`}
            >
              {/* Header: Status + Name */}
              <div className="flex items-start gap-3 mb-2">
                <div
                  className={`${stateColor} rounded-full w-2 h-2 mt-1.5 flex-shrink-0 ${
                    container.state === 'running' ? 'animate-pulse' : ''
                  }`}
                />
                <div className="flex-1 min-w-0">
                  <div className="font-mono text-sm text-white truncate">{container.name}</div>
                  <div className="text-xs text-slate-400 truncate">{container.image}</div>
                </div>
              </div>

              {/* Ports */}
              {container.ports.length > 0 && (
                <div className="mb-2 flex flex-wrap gap-2">
                  {container.ports.map((port, idx) => (
                    <button
                      key={idx}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.open(`http://localhost:${port.host}`, '_blank')
                      }}
                      className="text-xs px-2 py-1 rounded bg-slate-700/50 text-cyan-400 hover:bg-slate-600 border border-cyan-500/30 font-mono"
                    >
                      {port.host}:{port.container}
                    </button>
                  ))}
                </div>
              )}

              {/* Stats */}
              {stats && container.state === 'running' && (
                <div className="mb-2 space-y-1 text-xs text-slate-400">
                  <div className="flex items-center justify-between">
                    <span>CPU: {stats.cpu_percent.toFixed(1)}%</span>
                    <div className="w-20 h-1 bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-cyan-500 to-emerald-500"
                        style={{ width: `${Math.min(stats.cpu_percent, 100)}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>
                      RAM: {(stats.memory_usage / 1024 / 1024).toFixed(0)}MB ({stats.memory_percent.toFixed(1)}%)
                    </span>
                    <div className="w-20 h-1 bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-500 to-red-500"
                        style={{ width: `${Math.min(stats.memory_percent, 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-2 justify-end">
                {container.state === 'running' ? (
                  <>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleAction(container.id, 'restart')
                      }}
                      disabled={actionLoading === `${container.id}:restart`}
                      className="p-1.5 rounded hover:bg-slate-700 text-amber-400 disabled:opacity-50"
                      title="Restart"
                    >
                      <RotateCw className="w-4 h-4" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleAction(container.id, 'stop')
                      }}
                      disabled={actionLoading === `${container.id}:stop`}
                      className="p-1.5 rounded hover:bg-slate-700 text-red-400 disabled:opacity-50"
                      title="Stop"
                    >
                      <Square className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      handleAction(container.id, 'start')
                    }}
                    disabled={actionLoading === `${container.id}:start`}
                    className="p-1.5 rounded hover:bg-slate-700 text-emerald-400 disabled:opacity-50"
                    title="Start"
                  >
                    <Play className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Uptime */}
              {container.uptime && (
                <div className="mt-2 text-xs text-slate-500">↑ {container.uptime}</div>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
