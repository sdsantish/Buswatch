import React, { useCallback, useState } from 'react'
import { Plus, Edit2, Trash2 } from 'lucide-react'
import { FunctionHostConfig } from '../services/functions-admin.service'

interface HostListProps {
  hosts: FunctionHostConfig[]
  selectedHostId: string | null
  onSelectHost: (hostId: string) => void
  onAddHost: (config: Omit<FunctionHostConfig, 'id'>) => void
  onDeleteHost: (hostId: string) => void
}

export function HostList({
  hosts,
  selectedHostId,
  onSelectHost,
  onAddHost,
  onDeleteHost,
}: HostListProps) {
  const [showModal, setShowModal] = useState(false)
  const [form, setForm] = useState({
    name: '',
    host: 'localhost',
    port: 7071,
    masterKey: '',
    dockerContainerName: '',
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) return

    onAddHost({
      name: form.name,
      host: form.host,
      port: form.port,
      masterKey: form.masterKey || undefined,
      dockerContainerName: form.dockerContainerName || undefined,
    })

    setForm({ name: '', host: 'localhost', port: 7071, masterKey: '', dockerContainerName: '' })
    setShowModal(false)
  }

  return (
    <div className="workspace-panel rounded-lg flex flex-col h-full">
      <div className="p-4 border-b border-[rgba(255,255,255,0.08)]">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-[#cbd5e1]">Function Hosts</h2>
          <button
            onClick={() => setShowModal(true)}
            className="btn-primary-compact inline-flex items-center gap-1"
          >
            <Plus size={14} />
            Add
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 p-3">
        {hosts.length === 0 ? (
          <div className="text-xs text-[#64748b] text-center py-6">
            No Function Hosts configured. Add one to get started.
          </div>
        ) : (
          hosts.map((host) => (
            <div
              key={host.id}
              onClick={() => onSelectHost(host.id)}
              className={`card-function cursor-pointer transition-all ${
                selectedHostId === host.id
                  ? 'ring-2 ring-[#10B981] bg-[#0f1823]'
                  : 'hover:bg-[#1a202e]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-[#cbd5e1] truncate">{host.name}</p>
                  <p className="text-xs text-[#64748b] truncate">
                    {host.host}:{host.port}
                  </p>
                </div>
                <div className="flex gap-1 flex-shrink-0">
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                    }}
                    className="p-1 hover:bg-[#1e293b] rounded transition-colors"
                  >
                    <Edit2 size={12} className="text-[#94a3b8]" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      onDeleteHost(host.id)
                    }}
                    className="p-1 hover:bg-red-900/20 rounded transition-colors"
                  >
                    <Trash2 size={12} className="text-red-400" />
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-[#11151c] border border-[rgba(255,255,255,0.08)] rounded-lg p-4 w-96 max-w-[90%]">
            <h3 className="text-sm font-semibold text-[#cbd5e1] mb-4">Add Function Host</h3>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="text-xs text-[#94a3b8] block mb-1">Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g., Local Dev"
                  className="w-full px-2 py-1 text-xs bg-[#0a0d11] border border-[rgba(255,255,255,0.1)] rounded text-[#cbd5e1] placeholder-[#64748b]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-[#94a3b8] block mb-1">Host</label>
                  <input
                    type="text"
                    value={form.host}
                    onChange={(e) => setForm({ ...form, host: e.target.value })}
                    className="w-full px-2 py-1 text-xs bg-[#0a0d11] border border-[rgba(255,255,255,0.1)] rounded text-[#cbd5e1]"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#94a3b8] block mb-1">Port</label>
                  <input
                    type="number"
                    value={form.port}
                    onChange={(e) => setForm({ ...form, port: parseInt(e.target.value) || 7071 })}
                    className="w-full px-2 py-1 text-xs bg-[#0a0d11] border border-[rgba(255,255,255,0.1)] rounded text-[#cbd5e1]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-[#94a3b8] block mb-1">Master Key (optional)</label>
                <input
                  type="password"
                  value={form.masterKey}
                  onChange={(e) => setForm({ ...form, masterKey: e.target.value })}
                  placeholder="_master"
                  className="w-full px-2 py-1 text-xs bg-[#0a0d11] border border-[rgba(255,255,255,0.1)] rounded text-[#cbd5e1] placeholder-[#64748b]"
                />
              </div>

              <div>
                <label className="text-xs text-[#94a3b8] block mb-1">Docker Container Name (optional)</label>
                <input
                  type="text"
                  value={form.dockerContainerName}
                  onChange={(e) => setForm({ ...form, dockerContainerName: e.target.value })}
                  placeholder="e.g., my-functions-container"
                  className="w-full px-2 py-1 text-xs bg-[#0a0d11] border border-[rgba(255,255,255,0.1)] rounded text-[#cbd5e1] placeholder-[#64748b]"
                />
              </div>

              <div className="flex gap-2 justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="btn-secondary-compact"
                >
                  Cancel
                </button>
                <button type="submit" className="btn-primary-compact">
                  Add Host
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
