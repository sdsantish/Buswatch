import { useCallback, useEffect, useMemo, useState } from 'react'
import { Database } from 'lucide-react'
import { getBus, readStored, toast, useBreadcrumb, useRealtimeEvent, useRemoteParams, useRoom, useStoredState, writeStored, type BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { ConfirmDialog, EmptyState, ErrorBanner, SettingsDialog, SpinUpButton } from '@buswatch/shared-sdk/ui'
import { ENGINE_LABEL, STATE_KEY, dbApi, errorText, type Connection, type ConnectionInput, type ConnectionStatus, type Engine, type EngineInfo, type QueryResult, type SchemaInfo, type TableResult } from './api'
import { DataPanel, type Mode } from './components/DataPanel'
import { MigrationsPanel } from './components/MigrationsPanel'
import { ConnectionDialog, NameDialog, TableDesigner } from './components/Dialogs'
import { ExplorerPanel } from './components/ExplorerPanel'
import { RowInspector, type RowMode } from './components/RowInspector'
import { StructurePanel } from './components/StructurePanel'
import './index.css'

type Confirm = { title: string; body: string; label: string; run: () => Promise<void> }

export default function App(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  const [engines, setEngines] = useState<Record<Engine, EngineInfo> | null>(null)
  const [connections, setConnections] = useState<Connection[]>([])
  const [lastConnection, setLastConnection] = useStoredState<string | null>('buswatch.postgres.connection', null)
  const [status, setStatus] = useState<ConnectionStatus>()
  const [databases, setDatabases] = useState<string[]>([])
  const [schemas, setSchemas] = useState<SchemaInfo[]>([])
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)
  const [result, setResult] = useState<QueryResult | null>(null)
  const [tableResult, setTableResult] = useState<TableResult | null>(null)
  const [rowMode, setRowMode] = useState<RowMode>('view')
  const [reloadKey, setReloadKey] = useState(0)
  const [connectionDialog, setConnectionDialog] = useState<'new' | 'edit' | null>(null)
  const [nameDialog, setNameDialog] = useState<'database' | 'schema' | null>(null)
  const [designer, setDesigner] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)

  useRoom('postgres')

  const connection = connections.find((item) => item.id === params.conn) ?? connections.find((item) => item.id === lastConnection) ?? connections[0] ?? null
  const connectionId = connection?.id ?? null
  const database = (params.db && databases.includes(params.db) ? params.db : null) ?? (connection && databases.includes(connection.database) ? connection.database : databases[0]) ?? null
  const mode: Mode = params.mode === 'sql' ? 'sql' : params.mode === 'structure' ? 'structure' : params.mode === 'migrations' ? 'migrations' : 'table'
  const table = params.schema && params.table ? { schema: params.schema, table: params.table } : null
  const writable = Boolean(connection && !connection.readOnly && status?.connected)

  const go = (next: Record<string, string | undefined>, replace = false) => {
    const merged = { ...params, ...next }
    props.navigate(Object.fromEntries(Object.entries(merged).filter((entry): entry is [string, string] => Boolean(entry[1]))), { replace })
  }

  // ---------------------------------------------------------------- loading

  const loadConnections = useCallback(async () => {
    try {
      const list = await dbApi.connections()
      setEngines(list.engines)
      setConnections(list.connections)
      // The workspace export carries the connections (credentials of local databases included).
      dbApi
        .state()
        .then((state) => writeStored(STATE_KEY, state.connections))
        .catch(() => undefined)
    } catch (failure) {
      setError(errorText(failure))
    }
  }, [])

  const loadDatabase = useCallback(async () => {
    if (!connectionId) return
    setLoading(true)
    try {
      const next = await dbApi.status(connectionId)
      setStatus(next)
      if (!next.connected) {
        setDatabases([])
        setSchemas([])
        return
      }
      const { databases: list } = await dbApi.databases(connectionId)
      setDatabases(list)
      setError(undefined)
    } catch (failure) {
      setError(errorText(failure))
    } finally {
      setLoading(false)
    }
  }, [connectionId])

  const loadSchemas = useCallback(async () => {
    if (!connectionId || !database || !status?.connected) return
    try {
      setSchemas((await dbApi.schemas(connectionId, database)).schemas)
      setError(undefined)
    } catch (failure) {
      setError(errorText(failure))
    }
  }, [connectionId, database, status?.connected])

  useEffect(() => void loadConnections(), [loadConnections])
  useEffect(() => {
    setStatus(undefined)
    setDatabases([])
    setSchemas([])
    void loadDatabase()
  }, [loadDatabase])
  useEffect(() => void loadSchemas(), [loadSchemas])
  useEffect(() => {
    if (connectionId && connectionId !== lastConnection) setLastConnection(connectionId)
  }, [connectionId, lastConnection, setLastConnection])

  // Not connected: check again every 5 s (the container may be started from elsewhere).
  useEffect(() => {
    if (!status || status.connected) return
    const timer = window.setInterval(() => void loadDatabase(), 5000)
    return () => window.clearInterval(timer)
  }, [status, loadDatabase])

  const refreshAll = useCallback(() => {
    void loadDatabase().then(() => loadSchemas())
    setReloadKey((key) => key + 1)
  }, [loadDatabase, loadSchemas])

  useRealtimeEvent('postgres:changed', (event) => {
    if (!event.connectionId) return void loadConnections()
    if (event.connectionId !== connectionId) return
    void loadConnections()
    if (!event.database || event.database === database) refreshAll()
  })
  useRealtimeEvent('config:reloaded', (event) => event.module === 'postgres' && refreshAll())

  // Workspace import: the imported connections replace the saved ones.
  useEffect(
    () =>
      getBus().on('workspace:imported', ({ keys }) => {
        if (!keys.includes(STATE_KEY)) return
        const imported = readStored<Array<ConnectionInput & { id: string }> | null>(STATE_KEY, null)
        if (!imported) return
        dbApi
          .importState(imported)
          .then(() => (toast.success('Database connections imported', { description: `${imported.length} connection(s)` }), loadConnections()))
          .catch((failure: unknown) => toast.error('Could not import the database connections', { description: errorText(failure) }))
      }),
    [loadConnections],
  )

  useBreadcrumb('postgres', [connection?.name, database ?? undefined, mode === 'sql' ? 'SQL' : mode === 'migrations' ? 'Migrations' : table ? `${table.schema}.${table.table}` : undefined])

  const onResult = useCallback((next: QueryResult | null) => setResult(next), [])
  const onTableResult = useCallback((next: TableResult | null) => setTableResult(next), [])
  const row = result && selectedRow !== null ? (result.rows[selectedRow] ?? null) : null
  const columns = mode === 'table' && table && tableResult ? tableResult.columns : null
  const ref = table && database ? { database, schema: table.schema, table: table.table } : null

  // ---------------------------------------------------------------- actions

  const act = async (task: () => Promise<unknown>, success: string) => {
    await task()
    toast.success(success)
    refreshAll()
  }

  const ask = (next: Confirm) => setConfirm(next)
  const runConfirm = async () => {
    if (!confirm) return
    setConfirmBusy(true)
    try {
      await confirm.run()
      setConfirm(null)
    } catch (failure) {
      toast.error(errorText(failure))
    } finally {
      setConfirmBusy(false)
    }
  }

  const target = connection ? `${connection.name} · ${database ?? ''}` : ''
  const sizeHint = useMemo(() => (table ? schemas.find((item) => item.name === table.schema)?.tables.find((item) => item.name === table.table)?.estimatedRows : undefined), [schemas, table])

  return (
    <div className="flex h-full min-h-0 w-full">
      <ExplorerPanel
        connections={connections}
        connection={connection}
        status={status}
        databases={databases}
        database={database}
        schemas={schemas}
        error={error}
        loading={loading}
        selected={table}
        onConnection={(id) => go({ conn: id, db: undefined, schema: undefined, table: undefined })}
        onNewConnection={() => setConnectionDialog('new')}
        onEditConnection={() => setConnectionDialog('edit')}
        onOpenSettings={() => setSettingsOpen(true)}
        onRefresh={refreshAll}
        onDatabase={(name) => go({ conn: connectionId ?? undefined, db: name, schema: undefined, table: undefined })}
        onCreateDatabase={() => setNameDialog('database')}
        onDropDatabase={() =>
          database &&
          ask({
            title: 'Drop database',
            label: 'Drop database',
            body: `Drop ${database} on ${connection?.name}? Every schema, table and row in it is deleted, and open sessions are closed.`,
            run: () => act(() => dbApi.dropDatabase(connectionId!, database), `${database} dropped`).then(() => go({ db: undefined, schema: undefined, table: undefined })),
          })
        }
        onSelect={(schema, name) => {
          setSelectedRow(null)
          setRowMode('view')
          go({ conn: connectionId ?? undefined, db: database ?? undefined, schema, table: name, mode: mode === 'sql' || mode === 'migrations' ? undefined : params.mode })
        }}
        onCreateSchema={() => setNameDialog('schema')}
        onDropSchema={(schema) =>
          ask({
            title: 'Drop schema',
            label: 'Drop schema',
            body: connection?.engine === 'postgres' ? `Drop ${schema} and everything in it (CASCADE)?` : `Drop ${schema}? SQL Server only drops empty schemas.`,
            run: () => act(() => dbApi.dropSchema(connectionId!, database!, schema), `Schema ${schema} dropped`).then(() => {
              if (table?.schema === schema) go({ schema: undefined, table: undefined })
            }),
          })
        }
        onCreateTable={(schema) => setDesigner(schema)}
        onDropTable={(schema, name) =>
          ask({
            title: 'Drop table',
            label: 'Drop table',
            body: `Drop ${schema}.${name} and all its rows? This cannot be undone.`,
            run: () => act(() => dbApi.dropTable(connectionId!, { database: database!, schema, table: name }), `${schema}.${name} dropped`).then(() => {
              if (table?.table === name) go({ schema: undefined, table: undefined })
            }),
          })
        }
      />

      {!connection ? (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          <EmptyState icon={<Database size={18} />} title="No connections">Add one with + (PostgreSQL, SQL Server or MySQL).</EmptyState>
        </main>
      ) : status && !status.connected ? (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          <div className="w-[480px] space-y-3">
            <EmptyState icon={<Database size={18} />} title={`${ENGINE_LABEL[connection.engine]} is not reachable`}>
              Tried <span className="font-mono text-muted">{connection.user}@{connection.host}:{connection.port}/{connection.database}</span>.
            </EmptyState>
            <ErrorBanner>{status.error}</ErrorBanner>
            {connection.containerName && (
              <div className="flex justify-center">
                <SpinUpButton service={connection.id} label={`Start ${connection.containerName}`} ensure={() => dbApi.start(connection.id)} room="postgres" onReady={refreshAll} />
              </div>
            )}
          </div>
        </main>
      ) : (
        <>
          <DataPanel
            connectionId={connectionId}
            database={database}
            readOnly={Boolean(connection.readOnly)}
            reloadKey={reloadKey}
            mode={mode}
            onMode={(next) => {
              setSelectedRow(null)
              setRowMode('view')
              go({ mode: next === 'table' ? undefined : next }, true)
            }}
            table={table}
            connected={Boolean(status?.connected)}
            selectedRow={selectedRow}
            onSelectRow={(index) => {
              setSelectedRow(index)
              setRowMode('view')
            }}
            onResult={onResult}
            onTableResult={onTableResult}
            onNewRow={() => {
              setSelectedRow(null)
              setRowMode('new')
            }}
            structure={
              tableResult && ref ? (
                <StructurePanel
                  columns={tableResult.columns}
                  types={connection.types}
                  writable={writable}
                  onAdd={(column) => act(() => dbApi.addColumn(connectionId!, ref, column), `Column ${column.name} added`)}
                  onDrop={(column) =>
                    ask({
                      title: 'Drop column',
                      label: 'Drop column',
                      body: `Drop ${column} from ${ref.schema}.${ref.table}${sizeHint ? ` (~${sizeHint.toLocaleString()} rows)` : ''}? Its values are lost.`,
                      run: () => act(() => dbApi.dropColumn(connectionId!, ref, column), `Column ${column} dropped`),
                    })
                  }
                />
              ) : null
            }
            migrations={connectionId && database ? <MigrationsPanel key={`${connectionId}/${database}`} connectionId={connectionId} database={database} readOnly={Boolean(connection.readOnly)} /> : null}
          />
          {mode !== 'migrations' && (
          <RowInspector
            fields={result?.fields ?? []}
            row={row}
            index={selectedRow}
            columns={columns}
            mode={rowMode}
            writable={writable}
            onMode={setRowMode}
            onInsert={async (values) => {
              const inserted = await dbApi.insertRow(connectionId!, ref!, values)
              toast.success('Row inserted', { description: inserted.row ? JSON.stringify(inserted.row).slice(0, 120) : undefined })
              setRowMode('view')
              setReloadKey((key) => key + 1)
            }}
            onUpdate={async (key, values) => {
              const { affected } = await dbApi.updateRow(connectionId!, ref!, key, values)
              toast.success(affected ? `Row updated (${Object.keys(values).join(', ')})` : 'No row matched the key')
              setRowMode('view')
              setReloadKey((current) => current + 1)
            }}
            onDelete={(key) =>
              ask({
                title: 'Delete row',
                label: 'Delete row',
                body: `Delete the row ${Object.entries(key).map(([name, value]) => `${name} = ${value}`).join(', ')} from ${ref?.schema}.${ref?.table}?`,
                run: async () => {
                  const { affected } = await dbApi.deleteRow(connectionId!, ref!, key)
                  toast.success(affected ? 'Row deleted' : 'No row matched the key')
                  setSelectedRow(null)
                  setReloadKey((current) => current + 1)
                },
              })
            }
          />
          )}
        </>
      )}

      {connectionDialog && engines && (
        <ConnectionDialog
          connection={connectionDialog === 'edit' ? connection : null}
          engines={engines}
          onClose={() => setConnectionDialog(null)}
          onSave={async (input) => {
            if (connectionDialog === 'edit' && connection) {
              await dbApi.updateConnection(connection.id, input)
              toast.success(`${input.name} saved`)
            } else {
              const created = await dbApi.createConnection(input)
              toast.success(`${input.name} added`)
              go({ conn: created.id, db: undefined, schema: undefined, table: undefined })
            }
            setConnectionDialog(null)
            await loadConnections()
            refreshAll()
          }}
          onDelete={
            connectionDialog === 'edit' && connection
              ? () =>
                  ask({
                    title: 'Delete connection',
                    label: 'Delete connection',
                    body: `Remove the connection ${connection.name} from Buswatch? The database itself is not touched.`,
                    run: async () => {
                      await dbApi.deleteConnection(connection.id)
                      setConnectionDialog(null)
                      toast.success(`${connection.name} removed`)
                      go({ conn: undefined, db: undefined, schema: undefined, table: undefined })
                      await loadConnections()
                    },
                  })
              : undefined
          }
        />
      )}

      {nameDialog && connectionId && (
        <NameDialog
          title={nameDialog === 'database' ? 'New database' : 'New schema'}
          subtitle={nameDialog === 'database' ? connection?.name : target}
          placeholder={nameDialog === 'database' ? 'collections_db' : 'sales'}
          onClose={() => setNameDialog(null)}
          onSubmit={async (name) => {
            if (nameDialog === 'database') {
              await dbApi.createDatabase(connectionId, name)
              toast.success(`Database ${name} created`)
              go({ db: name, schema: undefined, table: undefined })
            } else {
              await dbApi.createSchema(connectionId, database!, name)
              toast.success(`Schema ${name} created`)
            }
            setNameDialog(null)
            refreshAll()
          }}
        />
      )}

      {designer && connection && database && (
        <TableDesigner
          target={`${target} · ${designer}`}
          types={connection.types}
          engine={connection.engine}
          onClose={() => setDesigner(null)}
          onSubmit={async (name, cols) => {
            await dbApi.createTable(connection.id, database, designer, name, cols)
            toast.success(`${designer}.${name} created`)
            setDesigner(null)
            refreshAll()
            go({ schema: designer, table: name, mode: 'structure' })
          }}
        />
      )}

      <ConfirmDialog open={confirm !== null} title={confirm?.title ?? ''} confirmLabel={confirm?.label ?? 'Confirm'} busy={confirmBusy} onCancel={() => setConfirm(null)} onConfirm={() => void runConfirm()}>
        {confirm?.body}
      </ConfirmDialog>

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/postgres"
        title="Databases"
        fields={{
          statementTimeoutMs: { label: 'Statement timeout (ms)', hint: 'Applies to every engine.' },
          maxRows: { label: 'Max rows (SQL console)' },
          composeFile: { label: 'docker-compose file', hint: 'Used to create a database container the first time (Spin up).' },
        }}
      />
    </div>
  )
}
