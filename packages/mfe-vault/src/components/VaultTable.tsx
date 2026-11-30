import { useState, useMemo } from 'react'
import type { VaultItemResponse } from '../services/vault-admin.service.js'

interface VaultTableProps {
  items: VaultItemResponse[]
  selectedLabel: string | null
  onEdit: (item: VaultItemResponse) => void
  onDelete: (id: string) => void
  onToggle: (id: string) => void
  isLoading: boolean
}

export function VaultTable({
  items,
  selectedLabel,
  onEdit,
  onDelete,
  onToggle,
  isLoading,
}: VaultTableProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [tab, setTab] = useState<'secrets' | 'flags'>('secrets')

  const filtered = useMemo(() => {
    let result = items
    if (selectedLabel !== null) {
      result = result.filter((item) => item.label === selectedLabel)
    }
    if (tab === 'secrets') {
      result = result.filter((item) => !item.isFeatureFlag)
    } else {
      result = result.filter((item) => item.isFeatureFlag)
    }
    if (searchTerm) {
      result = result.filter(
        (item) =>
          item.key.toLowerCase().includes(searchTerm.toLowerCase()) ||
          item.description?.toLowerCase().includes(searchTerm.toLowerCase())
      )
    }
    return result
  }, [items, selectedLabel, tab, searchTerm])

  return (
    <div className="flex flex-col h-full border-r border-gray-300">
      <div className="p-4 border-b border-gray-300">
        <h2 className="font-bold text-sm mb-2">Items</h2>
        <input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="search key or description..."
          className="w-full px-2 py-1 text-sm border border-gray-300 rounded mb-3"
        />
        <div className="flex gap-2">
          <button
            onClick={() => setTab('secrets')}
            className={`flex-1 px-2 py-1 text-xs rounded ${
              tab === 'secrets'
                ? 'bg-blue-500 text-white'
                : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            }`}
          >
            Secrets
          </button>
          <button
            onClick={() => setTab('flags')}
            className={`flex-1 px-2 py-1 text-xs rounded ${
              tab === 'flags'
                ? 'bg-blue-500 text-white'
                : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
            }`}
          >
            Feature Flags
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="p-4 text-gray-500 text-sm">Loading...</div>
        ) : filtered.length === 0 ? (
          <div className="p-4 text-gray-500 text-sm">No items found</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-gray-100 border-b border-gray-300">
              <tr>
                <th className="px-3 py-2 text-left">Key</th>
                <th className="px-3 py-2 w-12 text-center">Status</th>
                <th className="px-3 py-2 w-16 text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr
                  key={item.id}
                  className="border-b border-gray-200 hover:bg-gray-50"
                >
                  <td className="px-3 py-2 max-w-xs truncate">{item.key}</td>
                  <td className="px-3 py-2 text-center">
                    <span
                      className={`inline-block px-2 py-1 text-xs rounded ${
                        item.enabled
                          ? 'bg-green-100 text-green-700'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {item.enabled ? 'ON' : 'OFF'}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <button
                      onClick={() => onEdit(item)}
                      className="text-blue-500 hover:text-blue-700 text-xs mr-2"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => onToggle(item.id)}
                      className="text-purple-500 hover:text-purple-700 text-xs mr-2"
                    >
                      Toggle
                    </button>
                    <button
                      onClick={() => onDelete(item.id)}
                      className="text-red-500 hover:text-red-700 text-xs"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
