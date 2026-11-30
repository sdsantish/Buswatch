import { useEffect, useState } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { TrafficLog } from '../services/SandboxAdminService'
import { SandboxAdminService } from '../services/SandboxAdminService'

export function CenterPanel() {
  const [logs, setLogs] = useState<TrafficLog[]>([])
  const [filter, setFilter] = useState<'all' | 'inbound' | 'outbound'>('all')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadLogs()
    const interval = setInterval(loadLogs, 2000)
    return () => clearInterval(interval)
  }, [])

  async function loadLogs() {
    try {
      const data = await SandboxAdminService.getTrafficLogs()
      setLogs(data)
    } catch (err) {
      console.error('Failed to load traffic logs:', err)
    } finally {
      setLoading(false)
    }
  }

  async function handleClear() {
    if (!confirm('Clear all traffic logs?')) return
    try {
      await SandboxAdminService.clearTrafficLogs()
      await loadLogs()
    } catch (err) {
      console.error('Failed to clear logs:', err)
    }
  }

  const filtered = logs.filter((log) => filter === 'all' || log.direction === filter)

  return (
    <div className="flex flex-col h-screen bg-slate-900">
      <div className="border-b border-slate-700 p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-emerald-500">Live Traffic</h2>
          <div className="flex gap-2">
            <button
              onClick={loadLogs}
              className="p-2 hover:bg-slate-800 rounded transition"
            >
              <RefreshCw size={18} className="text-slate-400" />
            </button>
            <button
              onClick={handleClear}
              className="p-2 hover:bg-slate-800 rounded transition"
            >
              <Trash2 size={18} className="text-red-400" />
            </button>
          </div>
        </div>
        <div className="flex gap-2">
          {(['all', 'inbound', 'outbound'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1 rounded text-sm font-medium transition ${
                filter === f
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {f === 'all' ? 'All' : f === 'inbound' ? 'Mock APIs' : 'Webhooks'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <p className="text-slate-400 p-4">Loading...</p>
        ) : filtered.length === 0 ? (
          <p className="text-slate-400 p-4">No traffic</p>
        ) : (
          <div className="space-y-1 p-4">
            {filtered.map((log) => (
              <div key={log.id} className="bg-slate-800 p-2 rounded text-xs hover:bg-slate-750 transition">
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`font-bold px-2 py-1 rounded ${
                      log.direction === 'inbound'
                        ? 'bg-blue-900 text-blue-200'
                        : 'bg-purple-900 text-purple-200'
                    }`}
                  >
                    {log.direction === 'inbound' ? 'INBOUND' : 'OUTBOUND'}
                  </span>
                  <span className="text-amber-400 font-mono">{log.method}</span>
                  <span className={`font-bold ${
                    log.statusCode >= 400 ? 'text-red-400' : 'text-emerald-400'
                  }`}>
                    {log.statusCode}
                  </span>
                  <span className="text-slate-400 ml-auto">{log.latencyMs}ms</span>
                </div>
                <p className="text-slate-300 font-mono truncate">{log.path}</p>
                {log.scenarioName && (
                  <p className="text-slate-500 text-xs">{log.scenarioName}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
