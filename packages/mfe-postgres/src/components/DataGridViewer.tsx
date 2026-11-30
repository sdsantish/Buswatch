import { useMemo } from 'react'
import { RefreshCw, Play } from 'lucide-react'
import type { QueryResult, TableInfo } from '../services/postgres-admin.service.js'

interface DataGridViewerProps {
  mode: 'table' | 'query'
  selectedTable: TableInfo | null
  queryResult: QueryResult | null
  customSql: string
  onModeChange: (mode: 'table' | 'query') => void
  onQueryChange: (sql: string) => void
  onExecuteQuery: () => void
  onTableRefresh: () => void
  isLoading: boolean
  onRowSelect: (row: Record<string, any>) => void
}

export function DataGridViewer({
  mode,
  selectedTable,
  queryResult,
  customSql,
  onModeChange,
  onQueryChange,
  onExecuteQuery,
  onTableRefresh,
  isLoading,
  onRowSelect,
}: DataGridViewerProps) {
  const data = queryResult || { rows: [], rowCount: 0, executionTimeMs: 0 }
  const columns = useMemo(() => {
    if (data.rows.length === 0) return []
    return Object.keys(data.rows[0])
  }, [data.rows])

  const renderCell = (value: any) => {
    if (value === null || value === undefined) {
      return <span className="text-gray-600">NULL</span>
    }
    if (typeof value === 'boolean') {
      return <span className="text-blue-400">{value.toString()}</span>
    }
    if (typeof value === 'object') {
      return (
        <span className="text-emerald-400 font-mono text-xs">
          {JSON.stringify(value).substring(0, 50)}...
        </span>
      )
    }
    return <span className="text-gray-100">{String(value)}</span>
  }

  return (
    <div className="flex flex-col h-full border-r border-gray-700 bg-gray-900">
      {/* Top Bar */}
      <div className="p-4 border-b border-gray-700">
        <div className="flex gap-2 mb-3">
          <button
            onClick={() => onModeChange('table')}
            className={`px-3 py-1.5 text-xs rounded ${
              mode === 'table'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            }`}
          >
            Table View
          </button>
          <button
            onClick={() => onModeChange('query')}
            className={`px-3 py-1.5 text-xs rounded ${
              mode === 'query'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
            }`}
          >
            Custom SQL
          </button>
          {data.executionTimeMs > 0 && (
            <span className="text-xs text-gray-500 ml-auto">
              {data.executionTimeMs}ms • {data.rowCount} rows
            </span>
          )}
        </div>

        {mode === 'table' && selectedTable && (
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Filter..."
              className="flex-1 px-2 py-1.5 text-xs bg-gray-800 border border-gray-700 rounded text-gray-100"
            />
            <button
              onClick={onTableRefresh}
              disabled={isLoading}
              className="px-2 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded disabled:opacity-50 flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              Refresh
            </button>
          </div>
        )}

        {mode === 'query' && (
          <div className="space-y-2">
            <textarea
              value={customSql}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="SELECT * FROM table_name LIMIT 10"
              rows={3}
              className="w-full px-2 py-1.5 text-xs bg-gray-800 border border-gray-700 rounded text-gray-100 font-mono placeholder-gray-600"
            />
            <button
              onClick={onExecuteQuery}
              disabled={isLoading}
              className="w-full px-2 py-1.5 text-xs bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-50 flex items-center justify-center gap-1"
            >
              <Play className="w-3 h-3" />
              Run Query (Cmd+Enter)
            </button>
          </div>
        )}
      </div>

      {/* Results Grid */}
      <div className="flex-1 overflow-auto">
        {data.rows.length === 0 ? (
          <div className="p-8 text-center text-gray-500 text-xs">
            {selectedTable ? 'No data' : 'Select a table to view data'}
          </div>
        ) : (
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 bg-gray-800 border-b border-gray-700">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col}
                    className="px-3 py-2 text-left text-gray-400 font-mono border-r border-gray-700"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row, idx) => (
                <tr
                  key={idx}
                  onClick={() => onRowSelect(row)}
                  className="border-b border-gray-800 hover:bg-gray-800/50 cursor-pointer"
                >
                  {columns.map((col) => (
                    <td
                      key={`${idx}-${col}`}
                      className="px-3 py-2 border-r border-gray-800 max-w-xs truncate"
                    >
                      {renderCell(row[col])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
