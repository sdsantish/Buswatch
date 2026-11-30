import React, { useState } from 'react'
import { Play, Copy, Trash2 } from 'lucide-react'
import { InvocationHistory, FunctionInvokeResult } from '../services/functions-admin.service'

interface InvokerProps {
  history: InvocationHistory[]
  onClearHistory: () => void
  onExecute: (payload?: unknown) => Promise<void>
  isLoading?: boolean
  lastResult?: FunctionInvokeResult | null
}

export function Invoker({ history, onClearHistory, onExecute, isLoading, lastResult }: InvokerProps) {
  const [payloadJson, setPayloadJson] = useState('{}')
  const [copyFeedback, setCopyFeedback] = useState('')

  const handleFormatJson = () => {
    try {
      const parsed = JSON.parse(payloadJson)
      setPayloadJson(JSON.stringify(parsed, null, 2))
    } catch {
      // Invalid JSON, don't reformat
    }
  }

  const handleExecute = async () => {
    try {
      const payload = JSON.parse(payloadJson)
      await onExecute(payload)
    } catch {
      await onExecute({})
    }
  }

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text)
    setCopyFeedback('Copied!')
    setTimeout(() => setCopyFeedback(''), 1000)
  }

  return (
    <div className="workspace-panel rounded-lg flex flex-col h-full">
      <div className="p-4 border-b border-[rgba(255,255,255,0.08)]">
        <h2 className="text-sm font-semibold text-[#cbd5e1]">Invoker</h2>
      </div>

      <div className="flex-1 overflow-hidden flex flex-col">
        {/* Payload Editor */}
        <div className="flex-1 flex flex-col border-b border-[rgba(255,255,255,0.08)] overflow-hidden">
          <div className="p-3 border-b border-[rgba(255,255,255,0.08)] flex items-center justify-between">
            <label className="text-xs font-medium text-[#94a3b8]">Payload JSON</label>
            <button
              onClick={handleFormatJson}
              className="btn-secondary-compact"
            >
              Format
            </button>
          </div>

          <textarea
            value={payloadJson}
            onChange={(e) => setPayloadJson(e.target.value)}
            className="flex-1 p-3 font-mono text-xs bg-[#0a0d11] text-[#cbd5e1] border-0 focus:outline-none resize-none"
            placeholder="{}"
          />
        </div>

        {/* Response Area */}
        {lastResult && (
          <div className="flex-1 flex flex-col border-b border-[rgba(255,255,255,0.08)] overflow-hidden">
            <div className="p-3 border-b border-[rgba(255,255,255,0.08)]">
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium text-[#94a3b8]">Response</label>
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-medium ${
                      lastResult.statusCode >= 200 && lastResult.statusCode < 300
                        ? 'text-green-400'
                        : 'text-red-400'
                    }`}
                  >
                    {lastResult.statusCode} ({lastResult.responseTime}ms)
                  </span>
                  <button
                    onClick={() => copyToClipboard(JSON.stringify(lastResult.body, null, 2))}
                    className="p-1 hover:bg-[#1e293b] rounded transition-colors"
                  >
                    <Copy size={12} className="text-[#94a3b8]" />
                  </button>
                </div>
              </div>
              {copyFeedback && <span className="text-xs text-green-400">{copyFeedback}</span>}
            </div>

            <pre className="flex-1 p-3 font-mono text-xs bg-[#0a0d11] text-[#cbd5e1] overflow-auto">
              {typeof lastResult.body === 'string'
                ? lastResult.body
                : JSON.stringify(lastResult.body, null, 2)}
            </pre>
          </div>
        )}

        {/* History */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="p-3 border-b border-[rgba(255,255,255,0.08)] flex items-center justify-between">
            <label className="text-xs font-medium text-[#94a3b8]">Session History</label>
            <button
              onClick={onClearHistory}
              disabled={history.length === 0}
              className="btn-secondary-compact disabled:opacity-50"
            >
              Clear
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 p-2">
            {history.length === 0 ? (
              <div className="text-xs text-[#64748b] text-center py-4">
                No invocations yet.
              </div>
            ) : (
              history.map((item) => (
                <div
                  key={item.id}
                  className="card-function p-2 cursor-pointer"
                  onClick={() => copyToClipboard(JSON.stringify(item, null, 2))}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-[#cbd5e1] truncate">
                        {item.functionName}
                      </p>
                      <p className="text-xs text-[#64748b]">
                        {item.timestamp.toLocaleTimeString()}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded whitespace-nowrap ${
                        item.success ? 'bg-green-900 text-green-200' : 'bg-red-900 text-red-200'
                      }`}
                    >
                      {item.statusCode}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="p-3 border-t border-[rgba(255,255,255,0.08)]">
        <button
          onClick={handleExecute}
          disabled={isLoading}
          className="w-full btn-primary-compact py-2 inline-flex items-center justify-center gap-2"
        >
          <Play size={14} />
          {isLoading ? 'Executing...' : 'Execute'}
        </button>
      </div>
    </div>
  )
}
