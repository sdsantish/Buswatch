import { useEffect, useState } from 'react'
import { Copy, Eye, EyeOff } from 'lucide-react'
import { SubscriptionKey } from '@buswatch/svc-gateway'
import { GatewayAdminService } from '../services/GatewayAdminService'

export function RightPanel() {
  const [subscriptionKeys, setSubscriptionKeys] = useState<SubscriptionKey[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formData, setFormData] = useState({
    appId: '',
    name: '',
  })
  const [copiedId, setCopiedId] = useState<string | null>(null)

  useEffect(() => {
    loadKeys()
  }, [])

  async function loadKeys() {
    try {
      const data = await GatewayAdminService.getSubscriptionKeys()
      setSubscriptionKeys(data)
    } catch (err) {
      console.error('Failed to load subscription keys:', err)
    } finally {
      setLoading(false)
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    try {
      await GatewayAdminService.createSubscriptionKey(formData)
      setFormData({ appId: '', name: '' })
      setShowForm(false)
      await loadKeys()
    } catch (err) {
      console.error('Failed to create subscription key:', err)
    }
  }

  async function handleRevoke(keyId: string) {
    if (!confirm('Revoke this subscription key?')) return
    try {
      await GatewayAdminService.revokeSubscriptionKey(keyId)
      await loadKeys()
    } catch (err) {
      console.error('Failed to revoke key:', err)
    }
  }

  function copyToClipboard(text: string, id: string) {
    navigator.clipboard.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  return (
    <div className="border-l border-slate-700 p-4 overflow-y-auto max-h-screen flex flex-col">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-emerald-500 mb-3">Subscription Keys</h2>

        <button
          onClick={() => setShowForm(!showForm)}
          className="w-full bg-emerald-500 text-white px-3 py-2 rounded font-medium hover:bg-emerald-600 transition text-sm"
        >
          + New Key
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-slate-800 p-3 rounded mb-4 space-y-2">
          <input
            type="text"
            placeholder="App ID"
            value={formData.appId}
            onChange={(e) => setFormData({ ...formData, appId: e.target.value })}
            className="w-full px-2 py-1 bg-slate-700 text-white rounded text-sm"
            required
          />
          <input
            type="text"
            placeholder="Key Name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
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
      ) : subscriptionKeys.length === 0 ? (
        <p className="text-slate-400 text-sm">No subscription keys</p>
      ) : (
        <div className="space-y-2">
          {subscriptionKeys.map((key) => (
            <SubscriptionKeyCard
              key={key.id}
              subscriptionKey={key}
              onCopy={copyToClipboard}
              onRevoke={handleRevoke}
              isCopied={copiedId === key.id}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function SubscriptionKeyCard({
  subscriptionKey,
  onCopy,
  onRevoke,
  isCopied,
}: {
  subscriptionKey: SubscriptionKey
  onCopy: (text: string, id: string) => void
  onRevoke: (id: string) => void
  isCopied: boolean
}) {
  const [revealed, setRevealed] = useState(false)

  const expiresAt = new Date(subscriptionKey.expiresAt)
  const isExpired = expiresAt < new Date()
  const isActive = !subscriptionKey.revoked && !isExpired

  return (
    <div
      className={`p-3 rounded border ${
        isActive
          ? 'bg-slate-800 border-slate-700 hover:bg-slate-750'
          : 'bg-slate-900 border-slate-600 opacity-60'
      } transition`}
    >
      <div className="flex items-start justify-between mb-2">
        <div>
          <p className="font-medium text-white text-sm">{subscriptionKey.name}</p>
          <p className="text-xs text-slate-400">{subscriptionKey.appId}</p>
        </div>
        {!isActive && (
          <span className="text-xs bg-red-900 text-red-200 px-2 py-1 rounded">
            {subscriptionKey.revoked ? 'Revoked' : 'Expired'}
          </span>
        )}
      </div>

      <div className="bg-slate-900 p-2 rounded mb-2 flex items-center justify-between gap-2">
        <code className="text-xs text-slate-300 flex-1 truncate font-mono">
          {revealed ? subscriptionKey.id : '••••••••••••••••'}
        </code>
        <button
          onClick={() => setRevealed(!revealed)}
          className="p-1 hover:bg-slate-800 rounded transition"
        >
          {revealed ? (
            <EyeOff size={14} className="text-slate-400" />
          ) : (
            <Eye size={14} className="text-slate-400" />
          )}
        </button>
        <button
          onClick={() => onCopy(subscriptionKey.id, subscriptionKey.id)}
          className={`p-1 rounded transition ${
            isCopied ? 'bg-emerald-900 text-emerald-200' : 'hover:bg-slate-800 text-slate-400'
          }`}
        >
          <Copy size={14} />
        </button>
      </div>

      <div className="text-xs text-slate-400 mb-2">
        Expires: {expiresAt.toLocaleDateString()} {expiresAt.toLocaleTimeString()}
      </div>

      {isActive && (
        <button
          onClick={() => onRevoke(subscriptionKey.id)}
          className="w-full bg-red-900 hover:bg-red-800 text-red-200 px-2 py-1 rounded text-xs font-medium transition"
        >
          Revoke
        </button>
      )}
    </div>
  )
}
