import { useEffect, useState } from 'react'
import { Plus, Trash2, Eye } from 'lucide-react'
import { AppRegistration } from '@buswatch/svc-gateway'
import { GatewayAdminService } from '../services/GatewayAdminService'

export function LeftColumnApps() {
  const [apps, setApps] = useState<AppRegistration[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState({
    clientId: '',
    secret: '',
    displayName: '',
  })

  useEffect(() => {
    loadApps()
  }, [])

  async function loadApps() {
    try {
      const data = await GatewayAdminService.getApps()
      setApps(data)
    } catch (err) {
      console.error('Failed to load apps:', err)
    } finally {
      setLoading(false)
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault()
    try {
      await GatewayAdminService.registerApp(formData)
      setFormData({ clientId: '', secret: '', displayName: '' })
      setShowForm(false)
      await loadApps()
    } catch (err) {
      console.error('Failed to register app:', err)
    }
  }

  async function handleDelete(appId: string) {
    if (!confirm('Delete this app registration?')) return
    try {
      await GatewayAdminService.deleteApp(appId)
      await loadApps()
    } catch (err) {
      console.error('Failed to delete app:', err)
    }
  }

  return (
    <div className="border-r border-slate-700 p-4 overflow-y-auto max-h-screen">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-emerald-500">App Registrations</h2>
        <button
          onClick={() => setShowForm(!showForm)}
          className="p-2 hover:bg-slate-800 rounded transition"
        >
          <Plus size={18} className="text-emerald-500" />
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleRegister} className="bg-slate-800 p-3 rounded mb-4 space-y-2">
          <input
            type="text"
            placeholder="Client ID"
            value={formData.clientId}
            onChange={(e) => setFormData({ ...formData, clientId: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <input
            type="password"
            placeholder="Secret"
            value={formData.secret}
            onChange={(e) => setFormData({ ...formData, secret: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <input
            type="text"
            placeholder="Display Name"
            value={formData.displayName}
            onChange={(e) => setFormData({ ...formData, displayName: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 bg-emerald-500 text-white px-2 py-1 rounded text-sm hover:bg-emerald-600 transition"
            >
              Register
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
      ) : apps.length === 0 ? (
        <p className="text-slate-400 text-sm">No apps registered</p>
      ) : (
        <div className="space-y-2">
          {apps.map((app) => (
            <div key={app.appId} className="bg-slate-800 p-3 rounded hover:bg-slate-750 transition">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-mono text-xs text-emerald-400">{app.appId.substring(0, 8)}</span>
                <button
                  onClick={() => handleDelete(app.appId)}
                  className="p-1 hover:bg-slate-700 rounded transition"
                >
                  <Trash2 size={14} className="text-red-400" />
                </button>
              </div>
              <p className="text-sm font-medium text-white mb-1">{app.displayName}</p>
              <p className="text-xs text-slate-400 font-mono">{app.clientId}</p>
              <div className="mt-2 flex gap-1 flex-wrap">
                {app.scopes?.slice(0, 2).map((scope) => (
                  <span key={scope} className="text-xs bg-slate-700 text-slate-200 px-2 py-1 rounded">
                    {scope}
                  </span>
                ))}
                {app.scopes && app.scopes.length > 2 && (
                  <span className="text-xs bg-slate-700 text-slate-400 px-2 py-1 rounded">
                    +{app.scopes.length - 2}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function LeftColumnRoutes() {
  const [routes, setRoutes] = useState([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState({
    pathPrefix: '',
    targetUrl: '',
  })

  useEffect(() => {
    loadRoutes()
  }, [])

  async function loadRoutes() {
    try {
      const data = await GatewayAdminService.getRoutes()
      setRoutes(data)
    } catch (err) {
      console.error('Failed to load routes:', err)
    } finally {
      setLoading(false)
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    try {
      await GatewayAdminService.createRoute(formData)
      setFormData({ pathPrefix: '', targetUrl: '' })
      setShowForm(false)
      await loadRoutes()
    } catch (err) {
      console.error('Failed to create route:', err)
    }
  }

  async function handleDelete(routeId: string) {
    if (!confirm('Delete this route?')) return
    try {
      await GatewayAdminService.deleteRoute(routeId)
      await loadRoutes()
    } catch (err) {
      console.error('Failed to delete route:', err)
    }
  }

  return (
    <div className="border-t border-slate-700 p-4 overflow-y-auto max-h-[50vh]">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold text-emerald-500">API Routes</h2>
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
            placeholder="/api/users"
            value={formData.pathPrefix}
            onChange={(e) => setFormData({ ...formData, pathPrefix: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <input
            type="url"
            placeholder="http://backend:3000"
            value={formData.targetUrl}
            onChange={(e) => setFormData({ ...formData, targetUrl: e.target.value })}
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
      ) : routes.length === 0 ? (
        <p className="text-slate-400 text-sm">No routes configured</p>
      ) : (
        <div className="space-y-2">
          {routes.map((route: any) => (
            <div key={route.id} className="bg-slate-800 p-3 rounded hover:bg-slate-750 transition">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-mono text-xs text-emerald-400">{route.pathPrefix}</span>
                <button
                  onClick={() => handleDelete(route.id)}
                  className="p-1 hover:bg-slate-700 rounded transition"
                >
                  <Trash2 size={14} className="text-red-400" />
                </button>
              </div>
              <p className="text-xs text-slate-400">{route.targetUrl}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
