import React, { useEffect, useState } from 'react'
import { RefreshCw, Play, ExternalLink, Zap } from 'lucide-react'
import { FunctionHostConfig, FunctionHostStatus, AzureFunction } from '../services/functions-admin.service'

interface ControlPanelProps {
  host: FunctionHostConfig | null
  onStatusChange?: () => void
}

export function ControlPanel({ host, onStatusChange }: ControlPanelProps) {
  const [status, setStatus] = useState<FunctionHostStatus | null>(null)
  const [functions, setFunctions] = useState<AzureFunction[]>([])
  const [loading, setLoading] = useState(false)
  const [filterText, setFilterText] = useState('')

  useEffect(() => {
    if (!host) {
      setStatus(null)
      setFunctions([])
      return
    }

    const refreshStatus = async () => {
      setLoading(true)
      try {
        const response = await fetch('/api/functions/host-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: host.host,
            port: host.port,
            masterKey: host.masterKey,
          }),
          signal: AbortSignal.timeout(2000),
        })

        if (response.ok) {
          const data = await response.json()
          setStatus(data)
        } else {
          setStatus({ status: 'Offline' })
        }
      } catch {
        setStatus({ status: 'Offline' })
      } finally {
        setLoading(false)
      }
    }

    const fetchFunctions = async () => {
      try {
        const response = await fetch('/api/functions/functions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: host.host,
            port: host.port,
            masterKey: host.masterKey,
          }),
          signal: AbortSignal.timeout(2000),
        })

        if (response.ok) {
          const data = await response.json()
          setFunctions(data)
        } else {
          setFunctions([])
        }
      } catch {
        setFunctions([])
      }
    }

    refreshStatus()
    fetchFunctions()

    const interval = setInterval(() => {
      refreshStatus()
    }, 5000)

    return () => clearInterval(interval)
  }, [host])

  if (!host) {
    return (
      <div className="workspace-panel rounded-lg flex items-center justify-center h-full">
        <div className="text-center text-[#64748b]">
          <Zap size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">Select a Function Host to view details</p>
        </div>
      </div>
    )
  }

  const filteredFunctions = functions.filter(
    (fn) =>
      fn.name.toLowerCase().includes(filterText.toLowerCase()) ||
      fn.trigger.toLowerCase().includes(filterText.toLowerCase()),
  )

  const triggerBadgeColor: Record<string, string> = {
    Timer: 'bg-blue-900 text-blue-200',
    HTTP: 'bg-green-900 text-green-200',
    ServiceBus: 'bg-purple-900 text-purple-200',
    Queue: 'bg-orange-900 text-orange-200',
    Blob: 'bg-cyan-900 text-cyan-200',
    EventGrid: 'bg-pink-900 text-pink-200',
  }

  return (
    <div className="workspace-panel rounded-lg flex flex-col h-full">
      <div className="p-4 border-b border-[rgba(255,255,255,0.08)]">
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-[#cbd5e1] mb-1">{host.name}</h2>
          <div className="flex items-center justify-between">
            <p className="text-xs text-[#64748b]">
              http://{host.host}:{host.port}
            </p>
            <div className="flex items-center gap-2">
              <div className={`status-badge ${status?.status === 'Running' ? 'status-running' : 'status-offline'}`}>
                <span className="inline-block w-2 h-2 rounded-full" />
                {status?.status || 'Unknown'}
              </div>
              <button
                onClick={() => onStatusChange?.()}
                disabled={loading}
                className="p-1 hover:bg-[#1e293b] rounded transition-colors disabled:opacity-50"
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
          </div>
        </div>

        {status?.status === 'Running' && (
          <div className="text-xs text-[#94a3b8] mt-2">
            <p>Runtime: {status.version}</p>
            <p>Uptime: {status.processUptime ? `${Math.round(status.processUptime / 1000)}s` : '—'}</p>
          </div>
        )}
      </div>

      <div className="p-3 border-b border-[rgba(255,255,255,0.08)]">
        <input
          type="text"
          placeholder="Search functions..."
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          className="w-full px-2 py-1 text-xs bg-[#0a0d11] border border-[rgba(255,255,255,0.1)] rounded text-[#cbd5e1] placeholder-[#64748b]"
        />
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 p-3">
        {status?.status !== 'Running' ? (
          <div className="text-xs text-[#64748b] text-center py-6">
            Function Host is offline. Check the port and connection settings.
          </div>
        ) : filteredFunctions.length === 0 ? (
          <div className="text-xs text-[#64748b] text-center py-6">
            {functions.length === 0 ? 'No functions detected.' : 'No matches found.'}
          </div>
        ) : (
          filteredFunctions.map((fn) => (
            <div key={fn.name} className="card-function">
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-[#cbd5e1] truncate">{fn.name}</p>
                </div>
                <span className={`status-badge text-xs ${triggerBadgeColor[fn.trigger] || 'bg-gray-700 text-gray-200'}`}>
                  {fn.trigger}
                </span>
              </div>

              <div className="flex gap-1">
                {fn.trigger === 'Timer' && (
                  <button className="btn-secondary-compact inline-flex items-center gap-1">
                    <Play size={12} />
                    Trigger Now
                  </button>
                )}
                {fn.trigger === 'HTTP' && (
                  <button className="btn-secondary-compact inline-flex items-center gap-1">
                    <ExternalLink size={12} />
                    Load in Runner
                  </button>
                )}
                {fn.trigger === 'ServiceBus' && (
                  <button className="btn-secondary-compact inline-flex items-center gap-1">
                    <ExternalLink size={12} />
                    View Topic
                  </button>
                )}
                {fn.trigger === 'Blob' && (
                  <button className="btn-secondary-compact inline-flex items-center gap-1">
                    <ExternalLink size={12} />
                    View Storage
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
