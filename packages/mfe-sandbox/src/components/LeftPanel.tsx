import { useEffect, useState } from 'react'
import { Plus, Trash2, Copy, ChevronDown } from 'lucide-react'
import { MockEndpoint, MockScenario } from '../services/SandboxAdminService'
import { SandboxAdminService } from '../services/SandboxAdminService'

export function LeftPanel() {
  const [endpoints, setEndpoints] = useState<MockEndpoint[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState({ namespace: '', method: 'GET', path: '' })

  useEffect(() => {
    loadEndpoints()
  }, [])

  async function loadEndpoints() {
    try {
      const data = await SandboxAdminService.getEndpoints()
      setEndpoints(data)
    } catch (err) {
      console.error('Failed to load endpoints:', err)
    } finally {
      setLoading(false)
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    try {
      await SandboxAdminService.createEndpoint(formData)
      setFormData({ namespace: '', method: 'GET', path: '' })
      setShowForm(false)
      await loadEndpoints()
    } catch (err) {
      console.error('Failed to create endpoint:', err)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this endpoint?')) return
    try {
      await SandboxAdminService.deleteEndpoint(id)
      await loadEndpoints()
    } catch (err) {
      console.error('Failed to delete endpoint:', err)
    }
  }

  function copyUrl(endpoint: MockEndpoint) {
    const url = `http://localhost:4008/mock/${endpoint.namespace}${endpoint.path}`
    navigator.clipboard.writeText(url)
  }

  return (
    <div className="border-r border-slate-700 p-4 overflow-y-auto max-h-screen flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-emerald-500">Integrations</h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="p-2 hover:bg-slate-800 rounded transition"
        >
          <Plus size={18} className="text-emerald-500" />
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-slate-800 p-3 rounded mb-4 space-y-2">
          <input
            type="text"
            placeholder="Namespace"
            value={formData.namespace}
            onChange={(e) => setFormData({ ...formData, namespace: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <select
            value={formData.method}
            onChange={(e) => setFormData({ ...formData, method: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
          >
            <option>GET</option>
            <option>POST</option>
            <option>PUT</option>
            <option>DELETE</option>
            <option>PATCH</option>
          </select>
          <input
            type="text"
            placeholder="/resource"
            value={formData.path}
            onChange={(e) => setFormData({ ...formData, path: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 bg-emerald-500 text-white px-2 py-1 rounded text-sm hover:bg-emerald-600 transition"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="flex-1 bg-slate-700 text-white px-2 py-1 rounded text-sm hover:bg-slate-600 transition"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-slate-400 text-sm">Loading...</p>
      ) : endpoints.length === 0 ? (
        <p className="text-slate-400 text-sm">No endpoints</p>
      ) : (
        <div className="space-y-2">
          {endpoints.map((endpoint) => (
            <div
              key={endpoint.id}
              className="bg-slate-800 p-3 rounded hover:bg-slate-750 transition space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-amber-400">{endpoint.method}</span>
                <button
                  onClick={() => handleDelete(endpoint.id)}
                  className="p-1 hover:bg-slate-700 rounded transition"
                >
                  <Trash2 size={14} className="text-red-400" />
                </button>
              </div>
              <p className="text-xs text-slate-300 font-mono">{endpoint.namespace}</p>
              <p className="text-xs text-slate-400 font-mono">{endpoint.path}</p>
              <button
                onClick={() => copyUrl(endpoint)}
                className="w-full flex items-center gap-1 text-xs bg-slate-700 hover:bg-slate-600 text-slate-200 px-2 py-1 rounded transition"
              >
                <Copy size={12} /> Copy URL
              </button>
              <select
                value={endpoint.activeScenarioId}
                onChange={(e) =>
                  SandboxAdminService.setActiveScenario(endpoint.id, e.target.value)
                }
                className="w-full text-xs bg-slate-700 text-white px-2 py-1 rounded"
              >
                {endpoint.scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.statusCode})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
