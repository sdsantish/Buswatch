import { useState, useMemo } from 'react'
import { Search, AlertCircle, Database } from 'lucide-react'
import type { TableInfo, ConnectionStatus } from '../services/postgres-admin.service.js'

interface SchemaExplorerProps {
  tables: TableInfo[]
  connectionStatus: ConnectionStatus
  selectedTable: TableInfo | null
  onSelectTable: (table: TableInfo) => void
  onRefresh: () => void
  isLoading: boolean
}

export function SchemaExplorer({
  tables,
  connectionStatus,
  selectedTable,
  onSelectTable,
  onRefresh,
  isLoading,
}: SchemaExplorerProps) {
  const [searchTerm, setSearchTerm] = useState('')

  const filtered = useMemo(() => {
    if (!searchTerm) return tables
    return tables.filter((table) =>
      table.name.toLowerCase().includes(searchTerm.toLowerCase())
    )
  }, [tables, searchTerm])

  return (
    <div className="flex flex-col h-full border-r border-gray-700 bg-gray-950">
      {/* Connection Status */}
      <div className="p-4 border-b border-gray-700">
        <div className="flex items-center gap-2 mb-3">
          <div className={`w-2 h-2 rounded-full ${connectionStatus.connected ? 'bg-emerald-500' : 'bg-red-500'}`} />
          <span className="text-xs font-mono text-gray-400">
            {connectionStatus.connected
              ? `${connectionStatus.host}:${connectionStatus.port}/${connectionStatus.database}`
              : 'Disconnected'}
          </span>
        </div>
        {connectionStatus.error && (
          <div className="text-xs text-red-400 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <span>{connectionStatus.error}</span>
          </div>
        )}
      </div>

      {/* Search & Refresh */}
      <div className="p-4 border-b border-gray-700">
        <div className="flex gap-2 mb-3">
          <div className="flex-1 relative">
            <Search className="absolute left-2.5 top-2 w-4 h-4 text-gray-600" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search tables..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-gray-900 border border-gray-700 rounded text-gray-100 placeholder-gray-600"
            />
          </div>
          <button
            onClick={onRefresh}
            disabled={isLoading}
            className="px-2 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded disabled:opacity-50"
          >
            {isLoading ? '...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Tables List */}
      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="p-4 text-gray-500 text-xs text-center">
            {searchTerm ? 'No tables found' : 'No tables'}
          </div>
        ) : (
          <div className="space-y-1 p-2">
            {filtered.map((table) => (
              <div
                key={table.name}
                onClick={() => onSelectTable(table)}
                className={`p-3 rounded cursor-pointer transition-colors text-xs font-mono ${
                  selectedTable?.name === table.name
                    ? 'bg-emerald-600/20 border border-emerald-500/50'
                    : 'hover:bg-gray-900 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-500" />
                  <span className="flex-1">{table.name}</span>
                  <span className="text-gray-500 bg-gray-900 px-2 py-0.5 rounded text-xs">
                    {table.rowCount.toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
