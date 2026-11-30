import { useEffect, useState } from 'react'
import { Plus, Trash2, Send } from 'lucide-react'
import { WebhookTemplate } from '../services/SandboxAdminService'
import { SandboxAdminService } from '../services/SandboxAdminService'

export function RightPanel() {
  const [webhooks, setWebhooks] = useState<WebhookTemplate[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [sending, setSending] = useState<string | null>(null)
  const [formData, setFormData] = useState({
    namespace: '',
    name: '',
    targetUrl: '',
    method: 'POST',
    payload: '{}',
  })

  useEffect(() => {
    loadWebhooks()
  }, [])

  async function loadWebhooks() {
    try {
      const data = await SandboxAdminService.getWebhooks()
      setWebhooks(data)
    } catch (err) {
      console.error('Failed to load webhooks:', err)
    } finally {
      setLoading(false)
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    try {
      const payload = JSON.parse(formData.payload)
      await SandboxAdminService.createWebhook({
        ...formData,
        method: formData.method as any,
        payload,
      })
      setFormData({ namespace: '', name: '', targetUrl: '', method: 'POST', payload: '{}' })
      setShowForm(false)
      await loadWebhooks()
    } catch (err) {
      console.error('Failed to create webhook:', err)
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this webhook?')) return
    try {
      await SandboxAdminService.deleteWebhook(id)
      await loadWebhooks()
    } catch (err) {
      console.error('Failed to delete webhook:', err)
    }
  }

  async function handleDispatch(id: string) {
    setSending(id)
    try {
      const result = await SandboxAdminService.dispatchWebhook(id)
      console.log('Webhook dispatched:', result)
      alert(`Webhook sent! Status: ${result.statusCode}, Latency: ${result.latencyMs}ms`)
    } catch (err) {
      console.error('Failed to dispatch webhook:', err)
      alert(`Failed to dispatch webhook: ${err}`)
    } finally {
      setSending(null)
    }
  }

  return (
    <div className="border-l border-slate-700 p-4 overflow-y-auto max-h-screen flex flex-col">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-emerald-500 mb-3">Webhooks</h2>

        <button
          onClick={() => setShowForm(!showForm)}
          className="w-full bg-emerald-500 text-white px-3 py-2 rounded font-medium hover:bg-emerald-600 transition text-sm"
        >
          + New Webhook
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
          <input
            type="text"
            placeholder="Name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <input
            type="url"
            placeholder="Target URL"
            value={formData.targetUrl}
            onChange={(e) => setFormData({ ...formData, targetUrl: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <select
            value={formData.method}
            onChange={(e) => setFormData({ ...formData, method: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
          >
            <option>POST</option>
            <option>PUT</option>
            <option>PATCH</option>
          </select>
          <textarea
            placeholder='{"key": "value"}'
            value={formData.payload}
            onChange={(e) => setFormData({ ...formData, payload: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm font-mono text-xs"
            rows={3}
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
      ) : webhooks.length === 0 ? (
        <p className="text-slate-400 text-sm">No webhooks</p>
      ) : (
        <div className="space-y-2">
          {webhooks.map((webhook) => (
            <div key={webhook.id} className="bg-slate-800 p-3 rounded hover:bg-slate-750 transition">
              <div className="flex items-start justify-between mb-2">
                <div>
                  <p className="font-medium text-white text-sm">{webhook.name}</p>
                  <p className="text-xs text-slate-400">{webhook.namespace}</p>
                </div>
                <button
                  onClick={() => handleDelete(webhook.id)}
                  className="p-1 hover:bg-slate-700 rounded transition"
                >
                  <Trash2 size={14} className="text-red-400" />
                </button>
              </div>
              <p className="text-xs text-slate-500 font-mono truncate mb-2">{webhook.targetUrl}</p>
              <button
                onClick={() => handleDispatch(webhook.id)}
                disabled={sending === webhook.id}
                className="w-full flex items-center justify-center gap-1 bg-blue-900 hover:bg-blue-800 disabled:bg-slate-700 text-white px-2 py-1 rounded text-xs font-medium transition"
              >
                <Send size={12} /> {sending === webhook.id ? 'Sending...' : 'Send'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
