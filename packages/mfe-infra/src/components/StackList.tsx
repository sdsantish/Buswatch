import { useMemo } from 'react'
import { RefreshCw } from 'lucide-react'

interface StackListProps {
  containers: Array<{ id: string; compose_project?: string; state: string }>
  selectedStack: string | null
  onStackSelect: (stack: string | null) => void
  stateFilter: string
  onStateFilterChange: (state: string) => void
  isRefreshing: boolean
}

export function StackList({
  containers,
  selectedStack,
  onStackSelect,
  stateFilter,
  onStateFilterChange,
  isRefreshing,
}: StackListProps) {
  const stats = useMemo(() => {
    const running = containers.filter((c) => c.state === 'running').length
    const total = containers.length

    const stacks = new Map<string, number>()
    containers.forEach((c) => {
      const project = c.compose_project || 'Standalone'
      stacks.set(project, (stacks.get(project) ?? 0) + 1)
    })

    let totalMemory = 0
    // Memory calculation would need stats API calls
    // For now, placeholder
    return { running, total, stacks, totalMemory }
  }, [containers])

  return (
    <div className="border-r border-white/8 bg-gradient-to-b from-black to-slate-950 h-full overflow-y-auto p-4 w-full">
      {/* Global Summary */}
      <div className="space-y-3 mb-6">
        <div className="rounded-lg bg-slate-900/50 border border-white/8 p-3">
          <div className="text-xs text-slate-400 mb-1">Running Containers</div>
          <div className="text-2xl font-semibold text-emerald-400">
            {stats.running}
            <span className="text-sm text-slate-400 ml-2">/ {stats.total}</span>
          </div>
        </div>
      </div>

      {/* State Filter Pills */}
      <div className="mb-6">
        <div className="text-xs font-medium text-slate-400 mb-2">Status</div>
        <div className="flex gap-2 flex-wrap">
          {['all', 'running', 'exited', 'paused'].map((state) => (
            <button
              key={state}
              onClick={() => onStateFilterChange(state === 'all' ? '' : state)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-all ${
                (state === 'all' && !stateFilter) || stateFilter === state
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/50'
                  : 'bg-slate-800/50 text-slate-400 border border-white/8 hover:border-emerald-500/30'
              }`}
            >
              {state}
            </button>
          ))}
        </div>
      </div>

      {/* Stacks List */}
      <div>
        <div className="text-xs font-medium text-slate-400 mb-3 flex items-center justify-between">
          <span>Compose Stacks</span>
          {isRefreshing && <RefreshCw className="w-3 h-3 animate-spin" />}
        </div>
        <div className="space-y-2">
          {Array.from(stats.stacks.entries()).map(([stack, count]) => (
            <button
              key={stack}
              onClick={() => onStackSelect(selectedStack === stack ? null : stack)}
              className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-all border ${
                selectedStack === stack
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-slate-800/30 text-slate-300 border-white/8 hover:border-emerald-500/20'
              }`}
            >
              <div className="font-medium">{stack}</div>
              <div className="text-xs text-slate-500 mt-1">{count} containers</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
