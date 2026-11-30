import { useState } from 'react'

interface LabelListProps {
  labels: string[]
  selectedLabel: string | null
  onSelectLabel: (label: string | null) => void
  counts: Record<string, number>
}

export function LabelList({
  labels,
  selectedLabel,
  onSelectLabel,
  counts,
}: LabelListProps) {
  const [showNew, setShowNew] = useState(false)
  const [newLabel, setNewLabel] = useState('')

  const handleAdd = async () => {
    if (newLabel.trim()) {
      onSelectLabel(newLabel)
      setNewLabel('')
      setShowNew(false)
    }
  }

  return (
    <div className="flex flex-col h-full border-r border-gray-300">
      <div className="p-4 border-b border-gray-300">
        <h2 className="font-bold text-sm mb-2">Labels</h2>
        <button
          onClick={() => setShowNew(!showNew)}
          className="w-full px-2 py-1 text-sm bg-blue-500 text-white rounded hover:bg-blue-600"
        >
          + New Label
        </button>
      </div>

      {showNew && (
        <div className="p-4 border-b border-gray-300">
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="label name"
            className="w-full px-2 py-1 text-sm border border-gray-300 rounded mb-2"
            onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          />
          <div className="flex gap-2">
            <button
              onClick={handleAdd}
              className="flex-1 px-2 py-1 text-xs bg-green-500 text-white rounded hover:bg-green-600"
            >
              Add
            </button>
            <button
              onClick={() => {
                setShowNew(false)
                setNewLabel('')
              }}
              className="flex-1 px-2 py-1 text-xs bg-gray-400 text-white rounded hover:bg-gray-500"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        <div
          onClick={() => onSelectLabel(null)}
          className={`px-4 py-2 cursor-pointer text-sm ${
            selectedLabel === null ? 'bg-blue-100 font-bold' : 'hover:bg-gray-100'
          }`}
        >
          All ({Object.values(counts).reduce((a, b) => a + b, 0)})
        </div>

        {labels.map((label) => (
          <div
            key={label}
            onClick={() => onSelectLabel(label)}
            className={`px-4 py-2 cursor-pointer text-sm ${
              selectedLabel === label ? 'bg-blue-100 font-bold' : 'hover:bg-gray-100'
            }`}
          >
            {label} ({counts[label] || 0})
          </div>
        ))}
      </div>
    </div>
  )
}
