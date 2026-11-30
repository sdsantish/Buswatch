import { useState } from 'react'
import type { VaultItemResponse } from '../services/vault-admin.service.js'

interface EditorExporterProps {
  selectedItem: VaultItemResponse | null
  exportContent: string | null
  isCreating: boolean
  onCreateOrUpdate: (data: {
    key: string
    value?: string
    label: string
    description?: string
    contentType?: string
    enabled: boolean
    isFeatureFlag: boolean
  }) => Promise<void>
  onGenerateSecret: () => Promise<void>
  onExport: (format: 'env' | 'json' | 'yaml') => Promise<void>
  onClearForm: () => void
  isLoading: boolean
}

export function EditorExporter({
  selectedItem,
  exportContent,
  isCreating,
  onCreateOrUpdate,
  onGenerateSecret,
  onExport,
  onClearForm,
  isLoading,
}: EditorExporterProps) {
  const [formData, setFormData] = useState({
    key: selectedItem?.key || '',
    value: selectedItem?.value || '',
    label: selectedItem?.label || 'default',
    description: selectedItem?.description || '',
    contentType: selectedItem?.contentType || 'text/plain',
    enabled: selectedItem?.enabled ?? true,
    isFeatureFlag: selectedItem?.isFeatureFlag ?? false,
  })

  const [copyFeedback, setCopyFeedback] = useState('')

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, type } = e.target
    const value =
      type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await onCreateOrUpdate(formData)
      setFormData({
        key: '',
        value: '',
        label: 'default',
        description: '',
        contentType: 'text/plain',
        enabled: true,
        isFeatureFlag: false,
      })
    } catch (err) {
      console.error('Submit error:', err)
    }
  }

  const copyToClipboard = async () => {
    if (!exportContent) return
    try {
      await navigator.clipboard.writeText(exportContent)
      setCopyFeedback('Copied!')
      setTimeout(() => setCopyFeedback(''), 2000)
    } catch {
      setCopyFeedback('Failed to copy')
      setTimeout(() => setCopyFeedback(''), 2000)
    }
  }

  const downloadFile = async (format: 'env' | 'json' | 'yaml') => {
    try {
      await onExport(format)
      const a = document.createElement('a')
      const blob = new Blob([exportContent || ''], {
        type: format === 'json' ? 'application/json' : 'text/plain',
      })
      a.href = URL.createObjectURL(blob)
      a.download = `vault.${format}`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (err) {
      console.error('Download error:', err)
    }
  }

  return (
    <div className="flex flex-col h-full bg-gray-50 p-4 overflow-y-auto">
      <h2 className="font-bold text-sm mb-4">Editor & Exporter</h2>

      <form onSubmit={handleSubmit} className="bg-white p-4 rounded border border-gray-300 mb-4">
        <div className="mb-3">
          <label className="block text-xs font-semibold mb-1">Key *</label>
          <input
            type="text"
            name="key"
            value={formData.key}
            onChange={handleChange}
            placeholder="e.g. DatabasePassword"
            className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
            required
          />
        </div>

        <div className="mb-3">
          <label className="block text-xs font-semibold mb-1">Value</label>
          <textarea
            name="value"
            value={formData.value}
            onChange={handleChange}
            placeholder="secret value or flag description"
            rows={3}
            className="w-full px-2 py-1 text-sm border border-gray-300 rounded font-mono"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 mb-3">
          <div>
            <label className="block text-xs font-semibold mb-1">Label</label>
            <input
              type="text"
              name="label"
              value={formData.label}
              onChange={handleChange}
              className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Content Type</label>
            <select
              name="contentType"
              value={formData.contentType}
              onChange={handleChange}
              className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
            >
              <option>text/plain</option>
              <option>application/json</option>
              <option>text/x-yaml</option>
            </select>
          </div>
        </div>

        <div className="mb-3">
          <label className="block text-xs font-semibold mb-1">Description</label>
          <input
            type="text"
            name="description"
            value={formData.description}
            onChange={handleChange}
            placeholder="optional notes"
            className="w-full px-2 py-1 text-sm border border-gray-300 rounded"
          />
        </div>

        <div className="flex gap-3 mb-3">
          <label className="flex items-center text-xs">
            <input
              type="checkbox"
              name="enabled"
              checked={formData.enabled}
              onChange={handleChange}
              className="mr-2 w-4 h-4"
            />
            Enabled
          </label>
          <label className="flex items-center text-xs">
            <input
              type="checkbox"
              name="isFeatureFlag"
              checked={formData.isFeatureFlag}
              onChange={handleChange}
              className="mr-2 w-4 h-4"
            />
            Feature Flag
          </label>
        </div>

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={isLoading}
            className="flex-1 px-2 py-2 text-xs bg-green-500 text-white rounded hover:bg-green-600 disabled:opacity-50"
          >
            {isLoading ? 'Saving...' : selectedItem ? 'Update' : 'Create'}
          </button>
          <button
            type="button"
            onClick={onClearForm}
            className="flex-1 px-2 py-2 text-xs bg-gray-400 text-white rounded hover:bg-gray-500"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onGenerateSecret}
            disabled={isLoading}
            className="flex-1 px-2 py-2 text-xs bg-purple-500 text-white rounded hover:bg-purple-600 disabled:opacity-50"
          >
            Gen Secret
          </button>
        </div>
      </form>

      <div className="bg-white p-4 rounded border border-gray-300">
        <div className="flex gap-2 mb-3">
          <button
            onClick={() => downloadFile('env')}
            className="flex-1 px-2 py-1 text-xs bg-blue-500 text-white rounded hover:bg-blue-600"
          >
            Export .env
          </button>
          <button
            onClick={() => downloadFile('json')}
            className="flex-1 px-2 py-1 text-xs bg-blue-500 text-white rounded hover:bg-blue-600"
          >
            Export JSON
          </button>
          <button
            onClick={() => downloadFile('yaml')}
            className="flex-1 px-2 py-1 text-xs bg-blue-500 text-white rounded hover:bg-blue-600"
          >
            Export YAML
          </button>
        </div>

        {exportContent && (
          <div>
            <div className="flex justify-between items-center mb-2">
              <label className="text-xs font-semibold">Preview</label>
              <button
                onClick={copyToClipboard}
                className="text-xs bg-gray-300 px-2 py-1 rounded hover:bg-gray-400"
              >
                {copyFeedback || 'Copy'}
              </button>
            </div>
            <textarea
              value={exportContent}
              readOnly
              rows={6}
              className="w-full px-2 py-1 text-xs border border-gray-300 rounded bg-gray-100 font-mono"
            />
          </div>
        )}
      </div>
    </div>
  )
}
