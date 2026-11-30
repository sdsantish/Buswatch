import { useEffect, useState } from 'react'
import { LabelList } from './components/LabelList.js'
import { VaultTable } from './components/VaultTable.js'
import { EditorExporter } from './components/EditorExporter.js'
import { vaultAdminService, type VaultItemResponse } from './services/vault-admin.service.js'
import './App.css'

function App() {
  const [items, setItems] = useState<VaultItemResponse[]>([])
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null)
  const [selectedItem, setSelectedItem] = useState<VaultItemResponse | null>(null)
  const [exportContent, setExportContent] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    loadItems()
  }, [])

  const loadItems = async () => {
    try {
      setIsLoading(true)
      const data = await vaultAdminService.getItems()
      setItems(data)
    } catch (err) {
      console.error('Failed to load items:', err)
    } finally {
      setIsLoading(false)
    }
  }

  const labels = Array.from(new Set(items.map((item) => item.label))).sort()
  const counts = labels.reduce(
    (acc, label) => {
      acc[label] = items.filter((item) => item.label === label).length
      return acc
    },
    {} as Record<string, number>
  )

  const handleEdit = (item: VaultItemResponse) => {
    setSelectedItem(item)
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this item?')) return
    try {
      setIsLoading(true)
      await vaultAdminService.deleteItem(id)
      await loadItems()
      setSelectedItem(null)
    } catch (err) {
      console.error('Delete error:', err)
    } finally {
      setIsLoading(false)
    }
  }

  const handleToggle = async (id: string) => {
    try {
      setIsLoading(true)
      await vaultAdminService.toggleItem(id)
      await loadItems()
    } catch (err) {
      console.error('Toggle error:', err)
    } finally {
      setIsLoading(false)
    }
  }

  const handleCreateOrUpdate = async (data: Parameters<typeof vaultAdminService.createItem>[0]) => {
    try {
      setIsLoading(true)
      if (selectedItem) {
        await vaultAdminService.updateItem(selectedItem.id, data)
      } else {
        await vaultAdminService.createItem(data)
      }
      await loadItems()
      setSelectedItem(null)
      setExportContent(null)
    } catch (err) {
      console.error('Create/Update error:', err)
    } finally {
      setIsLoading(false)
    }
  }

  const handleGenerateSecret = async () => {
    try {
      const { secret } = await vaultAdminService.generateSecret()
      setExportContent(secret)
      // Auto-fill the value field (would need ref or state management)
    } catch (err) {
      console.error('Generate secret error:', err)
    }
  }

  const handleExport = async (format: 'env' | 'json' | 'yaml') => {
    try {
      setIsLoading(true)
      const blob = await vaultAdminService.exportConfig(format, selectedLabel || undefined)
      const text = await blob.text()
      setExportContent(text)
    } catch (err) {
      console.error('Export error:', err)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="flex h-screen bg-white">
      {/* Left: Labels */}
      <div className="w-1/4 min-w-48">
        <LabelList
          labels={labels}
          selectedLabel={selectedLabel}
          onSelectLabel={setSelectedLabel}
          counts={counts}
        />
      </div>

      {/* Center: Table */}
      <div className="w-1/2 min-w-96">
        <VaultTable
          items={items}
          selectedLabel={selectedLabel}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onToggle={handleToggle}
          isLoading={isLoading}
        />
      </div>

      {/* Right: Editor & Exporter */}
      <div className="w-1/4 min-w-48">
        <EditorExporter
          selectedItem={selectedItem}
          exportContent={exportContent}
          isCreating={!selectedItem}
          onCreateOrUpdate={handleCreateOrUpdate}
          onGenerateSecret={handleGenerateSecret}
          onExport={handleExport}
          onClearForm={() => setSelectedItem(null)}
          isLoading={isLoading}
        />
      </div>
    </div>
  )
}

export default App
