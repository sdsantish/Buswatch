import { useEffect, useState } from 'react'
import { SchemaExplorer } from './components/SchemaExplorer.js'
import { DataGridViewer } from './components/DataGridViewer.js'
import { RowInspector } from './components/RowInspector.js'
import { postgresAdminService, type TableInfo, type QueryResult, type ConnectionStatus } from './services/postgres-admin.service.js'
import './App.css'

function App() {
  const [tables, setTables] = useState<TableInfo[]>([])
  const [selectedTable, setSelectedTable] = useState<TableInfo | null>(null)
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null)
  const [selectedRow, setSelectedRow] = useState<Record<string, any> | null>(null)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>({ connected: false })
  const [mode, setMode] = useState<'table' | 'query'>('table')
  const [customSql, setCustomSql] = useState('')
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    loadSchema()
    checkConnection()
    const interval = setInterval(checkConnection, 5000)
    return () => clearInterval(interval)
  }, [])

  const checkConnection = async () => {
    try {
      const status = await postgresAdminService.getConnectionStatus()
      setConnectionStatus(status)
    } catch (err) {
      setConnectionStatus({ connected: false, error: 'Connection failed' })
    }
  }

  const loadSchema = async () => {
    try {
      setIsLoading(true)
      const schema = await postgresAdminService.getSchema()
      setTables(schema)
    } catch (err) {
      console.error('Failed to load schema:', err)
    } finally {
      setIsLoading(false)
    }
  }

  const handleTableSelect = async (table: TableInfo) => {
    setSelectedTable(table)
    setSelectedRow(null)
    try {
      setIsLoading(true)
      const result = await postgresAdminService.getTable(table.name)
      setQueryResult(result)
      setMode('table')
    } catch (err) {
      console.error('Failed to load table:', err)
    } finally {
      setIsLoading(false)
    }
  }

  const handleExecuteQuery = async () => {
    if (!customSql.trim()) return
    try {
      setIsLoading(true)
      const result = await postgresAdminService.executeQuery(customSql)
      setQueryResult(result)
      setSelectedRow(null)
    } catch (err) {
      console.error('Query failed:', err)
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100 font-sans">
      {/* Left: Schema Explorer */}
      <div className="w-1/4 min-w-64">
        <SchemaExplorer
          tables={tables}
          connectionStatus={connectionStatus}
          selectedTable={selectedTable}
          onSelectTable={handleTableSelect}
          onRefresh={loadSchema}
          isLoading={isLoading}
        />
      </div>

      {/* Center: Data Grid */}
      <div className="w-1/2 min-w-96">
        <DataGridViewer
          mode={mode}
          selectedTable={selectedTable}
          queryResult={queryResult}
          customSql={customSql}
          onModeChange={setMode}
          onQueryChange={setCustomSql}
          onExecuteQuery={handleExecuteQuery}
          onTableRefresh={() => selectedTable && handleTableSelect(selectedTable)}
          isLoading={isLoading}
          onRowSelect={setSelectedRow}
        />
      </div>

      {/* Right: Row Inspector */}
      <div className="w-1/4 min-w-64">
        <RowInspector
          selectedRow={selectedRow}
          onShowSettings={() => {}}
          isLoading={isLoading}
        />
      </div>
    </div>
  )
}

export default App
