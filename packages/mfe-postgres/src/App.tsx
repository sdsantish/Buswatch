import { useCallback, useEffect, useState } from 'react'
import { Database } from 'lucide-react'
import { useBreadcrumb, useRealtimeEvent, useRemoteParams, useRoom, type BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { EmptyState, ErrorBanner, SettingsDialog, SpinUpButton } from '@buswatch/shared-sdk/ui'
import { pgApi, type PgStatus, type QueryResult, type SchemaInfo } from './api'
import { DataPanel, type Mode } from './components/DataPanel'
import { RowInspector } from './components/RowInspector'
import { SchemaPanel } from './components/SchemaPanel'
import './index.css'

export default function App(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  const [status, setStatus] = useState<PgStatus>()
  const [schemas, setSchemas] = useState<SchemaInfo[]>([])
  const [schemaError, setSchemaError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [selectedRow, setSelectedRow] = useState<number | null>(null)
  const [result, setResult] = useState<QueryResult | null>(null)

  const mode: Mode = params.mode === 'sql' ? 'sql' : 'table'
  const table = params.schema && params.table ? { schema: params.schema, table: params.table } : null

  useRoom('postgres')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const next = await pgApi.status()
      setStatus(next)
      if (next.connected) {
        const { schemas: list } = await pgApi.schema()
        setSchemas(list)
        setSchemaError(undefined)
      } else {
        setSchemas([])
      }
    } catch (failure) {
      setSchemaError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => void load(), [load])
  useRealtimeEvent('config:reloaded', (event) => event.module === 'postgres' && void load())

  // Sin conexión se vuelve a comprobar cada 5 s: el contenedor puede arrancarse desde fuera.
  useEffect(() => {
    if (!status || status.connected) return
    const timer = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(timer)
  }, [status, load])

  useBreadcrumb('postgres', [mode === 'sql' ? 'SQL' : table ? `${table.schema}.${table.table}` : undefined])

  const go = (next: Record<string, string | undefined>, replace = false) => {
    const merged = { ...params, ...next }
    props.navigate(Object.fromEntries(Object.entries(merged).filter((entry): entry is [string, string] => Boolean(entry[1]))), { replace })
  }

  const onResult = useCallback((next: QueryResult | null) => setResult(next), [])
  const row = result && selectedRow !== null ? (result.rows[selectedRow] ?? null) : null

  return (
    <div className="flex h-full min-h-0 w-full">
      <SchemaPanel
        status={status}
        schemas={schemas}
        error={schemaError}
        loading={loading}
        selected={table}
        onSelect={(schema, name) => go({ schema, table: name, mode: undefined })}
        onRefresh={() => void load()}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      {status && !status.connected ? (
        <main className="flex min-w-0 flex-1 items-center justify-center bg-base">
          <div className="w-[460px] space-y-3">
            <EmptyState icon={<Database size={18} />} title="PostgreSQL is not reachable">
              Tried <span className="font-mono text-muted">{status.user}@{status.host}:{status.port}/{status.database}</span>.
            </EmptyState>
            <ErrorBanner>{status.error}</ErrorBanner>
            <div className="flex justify-center">
              <SpinUpButton service="postgres" label="Start PostgreSQL container" ensure={pgApi.start} room="postgres" onReady={() => void load()} />
            </div>
          </div>
        </main>
      ) : (
        <>
          <DataPanel mode={mode} onMode={(next) => (setSelectedRow(null), go({ mode: next === 'sql' ? 'sql' : undefined }, true))} table={table} connected={Boolean(status?.connected)} selectedRow={selectedRow} onSelectRow={setSelectedRow} onResult={onResult} />
          <RowInspector fields={result?.fields ?? []} row={row} index={selectedRow} />
        </>
      )}
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/postgres"
        title="PostgreSQL settings"
        fields={{
          password: { secret: true },
          statementTimeoutMs: { label: 'Statement timeout (ms)' },
          maxRows: { label: 'Max rows (SQL runner)' },
          readOnly: { label: 'Read-only SQL runner', hint: 'Runs custom SQL inside BEGIN READ ONLY.' },
          containerName: { label: 'Docker container', hint: 'Started by "Start PostgreSQL container".' },
        }}
      />
    </div>
  )
}
