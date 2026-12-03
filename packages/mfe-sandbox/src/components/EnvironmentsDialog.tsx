import { useEffect, useState } from 'react'
import { Check, Eye, EyeOff, Plus, Save, Trash2, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, cx } from '@buswatch/shared-sdk/ui'
import { sandboxApi, type Environment, type KeyValue, type SandboxState } from '../api'
import { KeyValueTable } from './KeyValueTable'

/**
 * Environments of the Sandbox HTTP client: named sets of {{variables}}. The active one applies to every
 * send and to the callbacks of the mocks.
 */
export function EnvironmentsDialog({ state, onChange, onClose }: { state: SandboxState; onChange: (next: SandboxState) => void; onClose: () => void }) {
  const [selectedId, setSelectedId] = useState<string | null>(state.activeEnvironmentId ?? state.environments[0]?.id ?? null)
  const selected = state.environments.find((item) => item.id === selectedId)
  const [name, setName] = useState(selected?.name ?? '')
  const [variables, setVariables] = useState<KeyValue[]>(selected?.variables ?? [])
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toDelete, setToDelete] = useState<Environment | null>(null)

  useEffect(() => {
    setName(selected?.name ?? '')
    setVariables(selected?.variables ?? [])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const dirty = selected ? name !== selected.name || JSON.stringify(variables) !== JSON.stringify(selected.variables) : false

  const run = async (task: () => Promise<SandboxState>, success: string, after?: (next: SandboxState) => void) => {
    setBusy(true)
    try {
      const next = await task()
      onChange(next)
      toast.success(success)
      after?.(next)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const create = () => {
    const base = 'New environment'
    let candidate = base
    for (let index = 2; state.environments.some((item) => item.name.toLowerCase() === candidate.toLowerCase()); index += 1) candidate = `${base} ${index}`
    void run(() => sandboxApi.createEnvironment({ name: candidate, variables: [{ key: 'baseUrl', value: 'http://localhost:8080', enabled: true }] }), `${candidate} created`, (next) => setSelectedId(next.environments.at(-1)?.id ?? null))
  }

  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div className="flex h-[min(620px,90vh)] w-[min(880px,94vw)] overflow-hidden rounded-md border border-line-strong bg-surface shadow-2xl" onMouseDown={(event) => event.stopPropagation()} role="dialog" aria-label="Environments">
        <aside className="flex w-[220px] shrink-0 flex-col border-r border-line">
          <div className="flex items-center justify-between px-3 py-2.5">
            <span className="label">Environments</span>
            <button className="icon-btn h-6 w-6" onClick={create} disabled={busy} title="New environment" aria-label="New environment">
              <Plus size={13} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {state.environments.length === 0 && <p className="px-1 text-[11px] text-faint">No environments yet. Create one to keep base URLs, keys and ids as {'{{variables}}'}.</p>}
            {state.environments.map((environment) => {
              const active = environment.id === state.activeEnvironmentId
              return (
                <div key={environment.id} className={cx('group mb-0.5 flex items-center gap-1 rounded px-1.5 py-1', environment.id === selectedId ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}>
                  <button className="min-w-0 flex-1 truncate text-left text-xs" onClick={() => setSelectedId(environment.id)}>
                    {environment.name}
                  </button>
                  {active ? (
                    <span className="flex items-center gap-0.5 font-mono text-[9px] text-ok">
                      <Check size={10} /> active
                    </span>
                  ) : (
                    <button className="text-[10px] text-faint opacity-0 hover:text-fg focus:opacity-100 group-hover:opacity-100" onClick={() => void run(() => sandboxApi.activateEnvironment(environment.id), `${environment.name} is active`)}>
                      use
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          {state.activeEnvironmentId && (
            <button className="mx-2 mb-2 text-left text-[10px] text-faint hover:text-fg" onClick={() => void run(() => sandboxApi.activateEnvironment(null), 'No environment active')}>
              Deactivate the environment
            </button>
          )}
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            {selected ? (
              <input className="input h-7 max-w-[260px] flex-1" value={name} onChange={(event) => setName(event.target.value)} aria-label="Environment name" />
            ) : (
              <span className="flex-1 text-xs text-faint">Select or create an environment</span>
            )}
            <span className="flex-1" />
            {selected && (
              <>
                <button className="icon-btn h-7 w-7" onClick={() => setReveal((value) => !value)} title={reveal ? 'Hide values' : 'Show values'} aria-label={reveal ? 'Hide values' : 'Show values'}>
                  {reveal ? <EyeOff size={13} /> : <Eye size={13} />}
                </button>
                <button className="icon-btn h-7 w-7" onClick={() => setToDelete(selected)} title="Delete environment" aria-label="Delete environment">
                  <Trash2 size={13} />
                </button>
                <button
                  className="btn btn-primary h-7"
                  disabled={busy || !dirty || !name.trim()}
                  onClick={() => void run(() => sandboxApi.updateEnvironment(selected.id, { name: name.trim(), variables: variables.filter((row) => row.key.trim() || row.value) }), `${name.trim()} saved`)}
                >
                  <Save size={12} /> {dirty ? 'Save' : 'Saved'}
                </button>
              </>
            )}
            <button className="icon-btn h-7 w-7" onClick={onClose} aria-label="Close">
              <X size={14} />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {selected && (
              <>
                <KeyValueTable rows={variables} onChange={setVariables} keyPlaceholder="Variable" valuePlaceholder="Value" secretValues={!reveal} label="Variables" />
                <p className="mt-2 text-[10px] leading-4 text-ghost">
                  Use them as {'{{name}}'} in the URL, params, headers, body and auth of any request, and in the callbacks of the mocks. A value can itself use {'{{uuid}}'}, {'{{now+5m}}'} or {'{{request.body.x}}'} (callbacks).
                  Values are stored in .buswatch-data and travel with the workspace export.
                </p>
              </>
            )}
          </div>
        </section>
      </div>
      <ConfirmDialog
        open={toDelete !== null}
        title="Delete environment"
        confirmLabel="Delete"
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const target = toDelete
          setToDelete(null)
          if (target) void run(() => sandboxApi.deleteEnvironment(target.id), `${target.name} deleted`, (next) => setSelectedId(next.environments[0]?.id ?? null))
        }}
      >
        Delete <span className="text-fg">{toDelete?.name}</span> and its {toDelete?.variables.length ?? 0} variable(s)?
      </ConfirmDialog>
    </div>
  )
}
