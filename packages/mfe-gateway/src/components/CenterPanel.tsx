import { useEffect, useState } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { GatewayEvent } from '@buswatch/svc-gateway'
import { GatewayAdminService } from '../services/GatewayAdminService'

export function CenterPanel() {
  const [events, setEvents] = useState<GatewayEvent[]>([])
  const [filter, setFilter] = useState<'all' | 'token_issued' | 'request_proxied'>('all')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    loadEvents()
    const interval = setInterval(loadEvents, 2000)
    return () => clearInterval(interval)
  }, [])

  async function loadEvents() {
    try {
      const data = await GatewayAdminService.getAuditLog()
      setEvents(data)
    } catch (err) {
      console.error('Failed to load audit log:', err)
    } finally {
      setLoading(false)
    }
  }

  const filtered = events.filter((e) => filter === 'all' || e.type === filter)

  return (
    <div className="flex flex-col h-screen bg-slate-900">
      <div className="border-b border-slate-700 p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-semibold text-emerald-500">Live Traffic & Tokens</h2>
          <button
            onClick={loadEvents}
            className="p-2 hover:bg-slate-800 rounded transition"
          >
            <RefreshCw size={18} className="text-slate-400" />
          </button>
        </div>
        <div className="flex gap-2">
          {(['all', 'token_issued', 'request_proxied'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1 rounded text-sm font-medium transition ${
                filter === f
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {f === 'all' ? 'All' : f === 'token_issued' ? 'Tokens' : 'Requests'}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <p className="text-slate-400 p-4">Loading...</p>
        ) : filtered.length === 0 ? (
          <p className="text-slate-400 p-4">No events</p>
        ) : (
          <div className="space-y-1 p-4">
            {filtered.map((event, idx) => (
              <EventRow key={idx} event={event} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function EventRow({ event }: { event: GatewayEvent }) {
  const [expanded, setExpanded] = useState(false)

  const timeStr = new Date(event.timestamp).toLocaleTimeString()
  const isToken = event.type === 'token_issued'

  return (
    <div
      className="bg-slate-800 rounded cursor-pointer hover:bg-slate-750 transition"
      onClick={() => setExpanded(!expanded)}
    >
      <div className="p-2 flex items-center justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span
              className={`text-xs font-bold px-2 py-1 rounded ${
                isToken
                  ? 'bg-blue-900 text-blue-200'
                  : 'bg-green-900 text-green-200'
              }`}
            >
              {isToken ? 'TOKEN' : 'REQUEST'}
            </span>
            <span className="text-xs text-slate-400">{timeStr}</span>
          </div>
          <p className="text-sm text-white truncate font-mono">
            {isToken
              ? `${event.clientId}`
              : `${event.method} ${event.path}`}
          </p>
        </div>
        <span
          className={`text-xs font-bold ml-2 ${
            event.statusCode >= 400 ? 'text-red-400' : 'text-emerald-400'
          }`}
        >
          {event.statusCode || 'OK'}
        </span>
      </div>

      {expanded && (
        <div className="bg-slate-900 p-3 border-t border-slate-700 text-xs text-slate-300 font-mono">
          {isToken ? (
            <>
              <div className="mb-2">
                <span className="text-slate-400">Client ID:</span> {event.clientId}
              </div>
              <div className="mb-2">
                <span className="text-slate-400">Scopes:</span> {event.scopes?.join(', ') || 'none'}
              </div>
              <div>
                <span className="text-slate-400">TTL:</span> {event.ttl}s
              </div>
            </>
          ) : (
            <>
              <div className="mb-2">
                <span className="text-slate-400">Route:</span> {event.routeId}
              </div>
              <div className="mb-2">
                <span className="text-slate-400">Latency:</span> {event.latency}ms
              </div>
              <div>
                <span className="text-slate-400">Policy Result:</span>{' '}
                {event.policyResult || 'passed'}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
