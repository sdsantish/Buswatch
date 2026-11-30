import { Copy, Settings } from 'lucide-react'

interface RowInspectorProps {
  selectedRow: Record<string, any> | null
  onShowSettings: () => void
  isLoading: boolean
}

export function RowInspector({ selectedRow, onShowSettings }: RowInspectorProps) {
  const handleCopyJson = () => {
    if (selectedRow) {
      navigator.clipboard.writeText(JSON.stringify(selectedRow, null, 2))
    }
  }

  const renderValue = (value: any) => {
    if (value === null || value === undefined) {
      return <span className="text-gray-600">NULL</span>
    }
    if (typeof value === 'boolean') {
      return <span className="text-blue-400 font-semibold">{value.toString()}</span>
    }
    if (typeof value === 'object') {
      return (
        <pre className="text-xs text-emerald-400 bg-gray-800 p-2 rounded overflow-auto max-h-40 font-mono">
          {JSON.stringify(value, null, 2)}
        </pre>
      )
    }
    return <span className="text-gray-100 break-words">{String(value)}</span>
  }

  return (
    <div className="flex flex-col h-full border-gray-700 bg-gray-950">
      {/* Header */}
      <div className="p-4 border-b border-gray-700 flex items-center justify-between">
        <h2 className="text-xs font-semibold text-gray-300">Row Inspector</h2>
        <div className="flex gap-2">
          {selectedRow && (
            <button
              onClick={handleCopyJson}
              className="p-1.5 text-gray-400 hover:text-emerald-400 hover:bg-gray-800 rounded transition-colors"
              title="Copy as JSON"
            >
              <Copy className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={onShowSettings}
            className="p-1.5 text-gray-400 hover:text-blue-400 hover:bg-gray-800 rounded transition-colors"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4">
        {!selectedRow ? (
          <div className="text-xs text-gray-500 text-center pt-8">
            Click a row to inspect
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(selectedRow).map(([key, value]) => (
              <div key={key} className="border-b border-gray-800 pb-3 last:border-0">
                <div className="text-xs font-mono text-gray-400 mb-1">{key}</div>
                <div className="text-sm">{renderValue(value)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
