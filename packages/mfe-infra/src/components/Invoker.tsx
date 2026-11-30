import { useState, useEffect } from 'react'
import { Copy, RefreshCw, Settings2 } from 'lucide-react'
import type { DockerContainer, ContainerInspect } from '../services/infra-admin.service.js'
import { infraAdminService } from '../services/infra-admin.service.js'

interface InvokerProps {
  selectedContainer: DockerContainer | null
  onRefresh: () => void
}

export function Invoker({ selectedContainer, onRefresh }: InvokerProps) {
  const [activeTab, setActiveTab] = useState<'logs' | 'inspect'>('logs')
  const [logs, setLogs] = useState<string>('')
  const [inspect, setInspect] = useState<ContainerInspect | null>(null)
  const [logSearch, setLogSearch] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [showEnvValues, setShowEnvValues] = useState(false)

  useEffect(() => {
    if (!selectedContainer) return

    const loadData = async () => {
      setIsLoading(true)
      try {
        if (activeTab === 'logs') {
          const logData = await infraAdminService.getContainerLogs(selectedContainer.id)
          setLogs(logData.logs)
        } else {
          const inspectData = await infraAdminService.getContainerInspect(selectedContainer.id)
          setInspect(inspectData)
        }
      } catch (error) {
        console.error('Failed to load data:', error)
      } finally {
        setIsLoading(false)
      }
    }

    loadData()
  }, [selectedContainer, activeTab])

  if (!selectedContainer) {
    return (
      <div className="bg-gradient-to-b from-slate-950 to-black h-full overflow-y-auto p-6 flex items-center justify-center">
        <div className="text-center text-slate-400">
          <p className="text-sm">Select a container to view logs and details</p>
        </div>
      </div>
    )
  }

  const filteredLogs = logSearch
    ? logs
        .split('\n')
        .filter((line) => line.toLowerCase().includes(logSearch.toLowerCase()))
        .join('\n')
    : logs

  return (
    <div className="bg-gradient-to-b from-slate-950 to-black h-full overflow-hidden flex flex-col">
      {/* Header */}
      <div className="border-b border-white/8 bg-black/50 p-4 flex items-center justify-between">
        <div>
          <div className="font-mono text-sm text-white">{selectedContainer.name}</div>
          <div className="text-xs text-slate-400 mt-1">{selectedContainer.image}</div>
        </div>
        <button
          onClick={onRefresh}
          className="p-2 rounded hover:bg-slate-800 text-slate-400 hover:text-emerald-400 transition-colors"
          title="Refresh"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-white/8 bg-black/30">
        <button
          onClick={() => setActiveTab('logs')}
          className={`flex-1 px-4 py-3 text-sm font-medium transition-all border-b-2 ${
            activeTab === 'logs'
              ? 'text-emerald-400 border-emerald-500'
              : 'text-slate-400 border-transparent hover:text-slate-300'
          }`}
        >
          Live Logs
        </button>
        <button
          onClick={() => setActiveTab('inspect')}
          className={`flex-1 px-4 py-3 text-sm font-medium transition-all border-b-2 ${
            activeTab === 'inspect'
              ? 'text-emerald-400 border-emerald-500'
              : 'text-slate-400 border-transparent hover:text-slate-300'
          }`}
        >
          Environment & Network
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto">
        {activeTab === 'logs' && (
          <div className="h-full flex flex-col">
            {/* Search Bar */}
            <div className="p-4 border-b border-white/8 bg-black/50 flex-shrink-0">
              <input
                type="text"
                placeholder="Filter logs..."
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900/50 border border-white/8 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            {/* Logs Terminal */}
            <div className="flex-1 overflow-y-auto p-4 font-mono text-xs bg-black">
              {isLoading ? (
                <div className="text-slate-400">Loading logs...</div>
              ) : filteredLogs ? (
                <div className="space-y-0 text-slate-300 whitespace-pre-wrap break-words">
                  {filteredLogs}
                </div>
              ) : (
                <div className="text-slate-500">No logs available</div>
              )}
            </div>

            {/* Actions */}
            <div className="p-4 border-t border-white/8 bg-black/50 flex gap-2 justify-end">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(filteredLogs)
                }}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800/50 hover:bg-slate-700/50 text-sm text-slate-300 hover:text-emerald-400 transition-all"
                title="Copy logs"
              >
                <Copy className="w-4 h-4" />
                Copy
              </button>
            </div>
          </div>
        )}

        {activeTab === 'inspect' && (
          <div className="p-4">
            {isLoading ? (
              <div className="text-slate-400">Loading...</div>
            ) : inspect ? (
              <div className="space-y-6">
                {/* Networks */}
                <div>
                  <h3 className="font-semibold text-sm text-emerald-400 mb-3 flex items-center gap-2">
                    <Settings2 className="w-4 h-4" />
                    Networks & IPs
                  </h3>
                  <div className="space-y-2">
                    {Object.entries(inspect.networks).map(([net, info]) => (
                      <div key={net} className="p-3 rounded-lg bg-slate-900/30 border border-white/8">
                        <div className="font-mono text-sm text-cyan-400">{net}</div>
                        <div className="text-xs text-slate-400 mt-1">
                          IP: <span className="text-slate-300">{info.ip_address}</span>
                        </div>
                        {info.aliases.length > 0 && (
                          <div className="text-xs text-slate-400 mt-1">
                            Aliases:{' '}
                            <span className="text-slate-300">
                              {info.aliases.join(', ')}
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Mounts */}
                {inspect.mounts.length > 0 && (
                  <div>
                    <h3 className="font-semibold text-sm text-emerald-400 mb-3">Volumes & Mounts</h3>
                    <div className="space-y-2">
                      {inspect.mounts.map((mount, idx) => (
                        <div key={idx} className="p-3 rounded-lg bg-slate-900/30 border border-white/8">
                          <div className="text-xs text-slate-400">
                            <div className="font-mono text-slate-300">{mount.source}</div>
                            <div className="text-cyan-400">→ {mount.destination}</div>
                            <div className="text-amber-400">({mount.mode})</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Environment Variables */}
                <div>
                  <h3 className="font-semibold text-sm text-emerald-400 mb-3 flex items-center justify-between">
                    <span>Environment Variables</span>
                    <button
                      onClick={() => setShowEnvValues(!showEnvValues)}
                      className="text-xs px-2 py-1 rounded bg-slate-800/50 hover:bg-slate-700/50 text-slate-400 hover:text-emerald-400"
                    >
                      {showEnvValues ? 'Hide' : 'Show'} Values
                    </button>
                  </h3>
                  <div className="space-y-1 text-xs font-mono">
                    {Object.entries(inspect.env).map(([key, value]) => (
                      <div key={key} className="p-2 rounded-lg bg-slate-900/30 border border-white/8 break-all">
                        <span className="text-cyan-400">{key}</span>
                        <span className="text-slate-500">=</span>
                        <span className={showEnvValues ? 'text-slate-300' : 'text-slate-600'}>
                          {showEnvValues ? value : '•'.repeat(Math.min(value.length, 20))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-slate-500">No data available</div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
