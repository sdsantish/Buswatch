import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { ErrorBanner, cx } from '@buswatch/shared-sdk/ui'
import { ENGINE_LABEL, type ColumnSpec, type Connection, type ConnectionInput, type Engine, type EngineInfo } from '../api'

const NAME = /^[A-Za-z_][A-Za-z0-9_$\- ]{0,127}$/
const TYPE = /^[A-Za-z][A-Za-z0-9_ ]{0,60}(\(\s*(\d+|max)\s*(,\s*\d+\s*)?\))?( unsigned)?(\[\])?$/i

export function Modal({ title, subtitle, width = 520, onClose, children, footer }: { title: string; subtitle?: string; width?: number; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onCloseRef.current()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ width }} className="flex max-h-[88vh] animate-pop-in flex-col rounded-md border border-line-strong bg-surface shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate font-mono text-[10px] text-faint">{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>
      </div>
    </div>
  )
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-muted">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-faint">{hint}</span>}
    </label>
  )
}

/** New or edited connection: engine, server, credentials, read-only and the Docker container behind it. */
export function ConnectionDialog({
  connection,
  engines,
  onSave,
  onDelete,
  onClose,
}: {
  connection: Connection | null
  engines: Record<Engine, EngineInfo>
  onSave: (input: ConnectionInput) => Promise<void>
  onDelete?: () => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<ConnectionInput>(
    connection ?? { name: '', engine: 'postgres', host: 'localhost', port: 5432, user: '', password: '', database: '', ssl: false, readOnly: false, containerName: '' },
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof ConnectionInput>(key: K, value: ConnectionInput[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const valid = draft.name.trim() && draft.host.trim() && draft.user.trim() && Number.isInteger(draft.port) && draft.port > 0

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSave({ ...draft, name: draft.name.trim(), containerName: draft.containerName?.trim() || undefined })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={connection ? `Edit ${connection.name}` : 'New connection'}
      subtitle={engines[draft.engine]?.azure ? `Also for ${engines[draft.engine].azure}` : undefined}
      onClose={onClose}
      footer={
        <>
          {onDelete && (
            <button className="btn btn-ghost mr-auto text-[#FCA5A5]" onClick={onDelete}>
              <Trash2 size={12} /> Delete connection
            </button>
          )}
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!valid || busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex rounded border border-line p-0.5" role="tablist">
          {(Object.keys(ENGINE_LABEL) as Engine[]).map((engine) => (
            <button
              key={engine}
              role="tab"
              aria-selected={draft.engine === engine}
              className={cx('btn btn-ghost h-7 flex-1 justify-center', draft.engine === engine && 'bg-raised text-fg')}
              onClick={() => setDraft((current) => ({ ...current, engine, port: current.port === engines[current.engine]?.defaultPort || !current.port ? engines[engine].defaultPort : current.port }))}
            >
              {ENGINE_LABEL[engine]}
            </button>
          ))}
        </div>
        <Field label="Name">
          <input className="input" value={draft.name} onChange={(event) => set('name', event.target.value)} placeholder="Collections DB (local)" autoFocus />
        </Field>
        <div className="grid grid-cols-[1fr_96px] gap-2">
          <Field label="Host">
            <input className="input font-mono" value={draft.host} onChange={(event) => set('host', event.target.value)} spellCheck={false} />
          </Field>
          <Field label="Port">
            <input className="input font-mono" value={draft.port || ''} onChange={(event) => set('port', Number(event.target.value) || 0)} inputMode="numeric" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="User">
            <input className="input font-mono" value={draft.user} onChange={(event) => set('user', event.target.value)} spellCheck={false} />
          </Field>
          <Field label="Password">
            <input className="input font-mono" type="password" value={draft.password} onChange={(event) => set('password', event.target.value)} />
          </Field>
        </div>
        <Field label="Database" hint={draft.engine === 'sqlserver' ? 'master lists every database' : draft.engine === 'postgres' ? 'Database used to log in; the others appear in the selector' : 'Default database (optional)'}>
          <input className="input font-mono" value={draft.database} onChange={(event) => set('database', event.target.value)} spellCheck={false} />
        </Field>
        <Field label="Docker container (optional)" hint="Spin up starts it, or creates it from docker-compose.yml">
          <input className="input font-mono" value={draft.containerName ?? ''} onChange={(event) => set('containerName', event.target.value)} placeholder="buswatch-postgres" spellCheck={false} />
        </Field>
        <label className="flex items-center gap-2 text-[11px] text-muted">
          <input type="checkbox" checked={draft.ssl} onChange={(event) => set('ssl', event.target.checked)} /> TLS / encrypt (Azure)
        </label>
        <label className="flex items-center gap-2 text-[11px] text-muted">
          <input type="checkbox" checked={draft.readOnly} onChange={(event) => set('readOnly', event.target.checked)} /> Read-only: no row edits, no structure changes, and the SQL console cannot write
        </label>
        {error && <ErrorBanner>{error}</ErrorBanner>}
      </div>
    </Modal>
  )
}

/** Name of a new database or schema. */
export function NameDialog({ title, subtitle, placeholder, onSubmit, onClose }: { title: string; subtitle?: string; placeholder: string; onSubmit: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const invalid = name && !NAME.test(name) ? 'Letters, digits, _, $, - and spaces, starting with a letter or _' : null
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSubmit(name.trim())
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      width={420}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!name.trim() || Boolean(invalid) || busy} onClick={() => void submit()}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </>
      }
    >
      <form onSubmit={(event) => (event.preventDefault(), !invalid && name.trim() && void submit())} className="space-y-2">
        <input className="input font-mono" value={name} onChange={(event) => setName(event.target.value)} placeholder={placeholder} autoFocus spellCheck={false} />
        {invalid && <p className="text-[10px] text-[#FCA5A5]">{invalid}</p>}
        {error && <ErrorBanner>{error}</ErrorBanner>}
      </form>
    </Modal>
  )
}

interface DraftColumn extends ColumnSpec {
  key: number
}

let columnKey = 0

/** Column editor shared by the table designer and "add column". */
export function ColumnRow({ column, types, onChange, onRemove, showKeys = true }: { column: ColumnSpec; types: string[]; onChange: (patch: Partial<ColumnSpec>) => void; onRemove?: () => void; showKeys?: boolean }) {
  const listId = `types-${types.length}`
  return (
    <div className="grid grid-cols-[1.2fr_1fr_1fr_auto] items-center gap-1.5">
      <input className="input h-7 font-mono text-[11px]" placeholder="column" value={column.name} onChange={(event) => onChange({ name: event.target.value })} spellCheck={false} />
      <input className="input h-7 font-mono text-[11px]" list={listId} placeholder="type" value={column.type} onChange={(event) => onChange({ type: event.target.value })} spellCheck={false} />
      <datalist id={listId}>
        {types.map((type) => (
          <option key={type} value={type} />
        ))}
      </datalist>
      <input className="input h-7 font-mono text-[11px]" placeholder="default (SQL)" value={column.defaultValue ?? ''} disabled={column.identity} onChange={(event) => onChange({ defaultValue: event.target.value })} spellCheck={false} />
      <span className="flex items-center gap-2 text-[10px] text-muted">
        {showKeys && (
          <>
            <label className="flex items-center gap-1" title="Primary key">
              <input type="checkbox" checked={column.primaryKey} onChange={(event) => onChange({ primaryKey: event.target.checked, nullable: event.target.checked ? false : column.nullable })} /> PK
            </label>
            <label className="flex items-center gap-1" title="Auto-increment (identity / AUTO_INCREMENT)">
              <input type="checkbox" checked={column.identity} onChange={(event) => onChange({ identity: event.target.checked })} /> Auto
            </label>
          </>
        )}
        <label className="flex items-center gap-1" title="Allows NULL">
          <input type="checkbox" checked={column.nullable} disabled={column.primaryKey} onChange={(event) => onChange({ nullable: event.target.checked })} /> Null
        </label>
        {onRemove && (
          <button className="icon-btn h-6 w-6" onClick={onRemove} aria-label={`Remove ${column.name || 'column'}`}>
            <Trash2 size={11} />
          </button>
        )}
      </span>
    </div>
  )
}

export function columnError(column: ColumnSpec): string | null {
  if (!NAME.test(column.name)) return `Column name "${column.name}" is not valid`
  if (!TYPE.test(column.type.trim())) return `Column ${column.name}: "${column.type}" is not a valid type`
  return null
}

/** New table: name and columns (type, PK, auto-increment, NULL, default). */
export function TableDesigner({ target, types, engine, onSubmit, onClose }: { target: string; types: string[]; engine: Engine; onSubmit: (name: string, columns: ColumnSpec[]) => Promise<void>; onClose: () => void }) {
  const idType = engine === 'postgres' ? 'integer' : 'int'
  const [name, setName] = useState('')
  const [columns, setColumns] = useState<DraftColumn[]>([
    { key: ++columnKey, name: 'id', type: idType, nullable: false, primaryKey: true, identity: true },
    { key: ++columnKey, name: '', type: types.find((type) => /varchar|text/.test(type)) ?? '', nullable: true, primaryKey: false, identity: false },
  ])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const filled = columns.filter((column) => column.name.trim())
  const problem = !name.trim() ? null : !NAME.test(name) ? 'Table name is not valid' : filled.length === 0 ? 'Add at least one column' : filled.map(columnError).find(Boolean) ?? null

  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      await onSubmit(
        name.trim(),
        filled.map(({ key: _key, ...column }) => ({ ...column, name: column.name.trim(), type: column.type.trim(), defaultValue: column.defaultValue?.trim() || undefined })),
      )
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="New table"
      subtitle={target}
      width={720}
      onClose={onClose}
      footer={
        <>
          {problem && <span className="mr-auto text-[11px] text-[#FCA5A5]">{problem}</span>}
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!name.trim() || Boolean(problem) || busy} onClick={() => void submit()}>
            {busy ? 'Creating…' : 'Create table'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <input className="input font-mono" value={name} onChange={(event) => setName(event.target.value)} placeholder="table_name" autoFocus spellCheck={false} />
        <div className="space-y-1.5">
          <div className="label">Columns</div>
          {columns.map((column) => (
            <ColumnRow
              key={column.key}
              column={column}
              types={types}
              onChange={(patch) => setColumns((current) => current.map((item) => (item.key === column.key ? { ...item, ...patch } : item)))}
              onRemove={columns.length > 1 ? () => setColumns((current) => current.filter((item) => item.key !== column.key)) : undefined}
            />
          ))}
          <button className="btn btn-ghost h-7 px-2" onClick={() => setColumns((current) => [...current, { key: ++columnKey, name: '', type: '', nullable: true, primaryKey: false, identity: false }])}>
            <Plus size={12} /> Column
          </button>
        </div>
        <p className="text-[10px] text-faint">Without a primary key, rows can only be edited from the SQL console.</p>
        {error && <ErrorBanner>{error}</ErrorBanner>}
      </div>
    </Modal>
  )
}
