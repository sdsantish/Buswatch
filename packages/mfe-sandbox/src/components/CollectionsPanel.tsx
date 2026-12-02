import { useState, type FormEvent } from 'react'
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, Copy, Plus, Search, Settings2, Trash2, X } from 'lucide-react'
import { copyText, toast, useStoredState } from '@buswatch/shared-sdk'
import { ConfirmDialog, Highlight, Pill, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { newRequest, newScenario, sandboxApi, statusTone, type Integration, type SandboxState } from '../api'
import { EnvironmentsDialog } from './EnvironmentsDialog'

export type Selection = { kind: 'endpoint' | 'request'; id: string } | null

const METHOD_TINT: Record<string, string> = { GET: 'text-ok', POST: 'text-warn', PUT: 'text-[#93C5FD]', PATCH: 'text-[#C4B5FD]', DELETE: 'text-[#FCA5A5]' }

export function CollectionsPanel({
  state,
  mockBase,
  selection,
  onSelect,
  onChange,
}: {
  state?: SandboxState
  mockBase: string
  selection: Selection
  onSelect: (selection: Selection) => void
  onChange: (next: SandboxState) => void
}) {
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [toDelete, setToDelete] = useState<Integration | null>(null)
  const [environmentsOpen, setEnvironmentsOpen] = useState(false)
  /** Ids of the collapsed integrations (remembered per browser). */
  const [collapsed, setCollapsed] = useStoredState<string[]>('buswatch.sandbox.collapsed', [])
  const allIds = state?.integrations.map((item) => item.id) ?? []
  const allCollapsed = allIds.length > 0 && allIds.every((id) => collapsed.includes(id))
  const toggle = (id: string) => setCollapsed((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  const q = query.trim().toLowerCase()

  const run = async <T,>(task: () => Promise<SandboxState>, success?: string, after?: (next: SandboxState) => T) => {
    try {
      const next = await task()
      onChange(next)
      if (success) toast.success(success)
      after?.(next)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const addEndpoint = (integration: Integration) => {
    const scenario = newScenario()
    const existing = state?.endpoints.filter((endpoint) => endpoint.integrationId === integration.id).length ?? 0
    void run(
      () => sandboxApi.createEndpoint({ integrationId: integration.id, method: 'POST', path: `/new-endpoint-${existing + 1}`, scenarios: [scenario], activeScenarioId: scenario.id }),
      `Endpoint added to ${integration.name}`,
      (next) => {
        const created = next.endpoints.filter((endpoint) => endpoint.integrationId === integration.id).at(-1)
        if (created) onSelect({ kind: 'endpoint', id: created.id })
      },
    )
  }

  const addRequest = (integration: Integration) => {
    const existing = state?.requests.filter((request) => request.integrationId === integration.id).length ?? 0
    void run(
      () => sandboxApi.createRequest(newRequest(integration.id, `New request ${existing + 1}`)),
      `Request added to ${integration.name}`,
      (next) => {
        const created = next.requests.filter((request) => request.integrationId === integration.id).at(-1)
        if (created) onSelect({ kind: 'request', id: created.id })
      },
    )
  }

  return (
    <SidePanel id="sandbox.CollectionsPanel" side="left" defaultWidth={300} className="flex flex-col border-r border-line bg-surface">
      <div className="space-y-2 p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="label">Integrations</span>
            <Pill>{state?.integrations.length ?? 0}</Pill>
          </span>
          <span className="flex items-center gap-0.5">
            <button
              className="icon-btn h-6 w-6"
              onClick={() => setCollapsed(allCollapsed ? [] : allIds)}
              disabled={!allIds.length}
              title={allCollapsed ? 'Expand all' : 'Collapse all'}
              aria-label={allCollapsed ? 'Expand all integrations' : 'Collapse all integrations'}
            >
              {allCollapsed ? <ChevronsUpDown size={13} /> : <ChevronsDownUp size={13} />}
            </button>
            <button className="icon-btn h-6 w-6" onClick={() => setCreating((value) => !value)} title="New integration" aria-label="New integration">
              {creating ? <X size={13} /> : <Plus size={13} />}
            </button>
          </span>
        </div>
        {creating && (
          <NewIntegration
            onCancel={() => setCreating(false)}
            onSubmit={(input) => void run(() => sandboxApi.createIntegration(input), `${input.name} created`, () => setCreating(false))}
          />
        )}
        <div className="flex items-center gap-1">
          <select
            className="input h-7 min-w-0 flex-1 text-[11px]"
            value={state?.activeEnvironmentId ?? ''}
            onChange={(event) => void run(() => sandboxApi.activateEnvironment(event.target.value || null), event.target.value ? `${state?.environments.find((item) => item.id === event.target.value)?.name} is active` : 'No environment active')}
            aria-label="Active environment"
            title="Variables of the active environment apply to every request and callback"
          >
            <option value="">No environment</option>
            {state?.environments.map((environment) => (
              <option key={environment.id} value={environment.id}>
                {environment.name}
              </option>
            ))}
          </select>
          <button className="icon-btn h-7 w-7" onClick={() => setEnvironmentsOpen(true)} title="Manage environments" aria-label="Manage environments" disabled={!state}>
            <Settings2 size={13} />
          </button>
        </div>
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setQuery('')} placeholder="Filter mocks and requests" className="input pl-7" spellCheck={false} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {state?.integrations.length === 0 && <p className="px-2 text-[11px] text-faint">No integrations. Create one per external system you need to simulate.</p>}
        {state?.integrations.map((integration) => {
          const endpoints = state.endpoints.filter((endpoint) => endpoint.integrationId === integration.id && (!q || `${endpoint.method} ${endpoint.path} ${integration.namespace}`.toLowerCase().includes(q)))
          const requests = state.requests.filter((request) => request.integrationId === integration.id && (!q || `${request.name} ${request.method} ${request.url}`.toLowerCase().includes(q)))
          if (q && !endpoints.length && !requests.length && !integration.name.toLowerCase().includes(q)) return null
          // A filter shows the matches even inside a collapsed integration.
          const open = Boolean(q) || !collapsed.includes(integration.id)
          return (
            <section key={integration.id} className={open ? 'mb-3' : 'mb-0.5'}>
              <div className="group flex items-center gap-1 rounded px-1 py-1 hover:bg-raised">
                <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => toggle(integration.id)} aria-expanded={open} title={integration.description}>
                  <ChevronRight size={12} className={cx('shrink-0 text-faint transition-transform duration-150', open && 'rotate-90')} />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">{integration.name}</span>
                  {!open && (
                    <span className="shrink-0 font-mono text-[10px] text-faint">
                      {endpoints.length} mock{endpoints.length === 1 ? '' : 's'}
                      {requests.length ? ` · ${requests.length} req` : ''}
                    </span>
                  )}
                  <span className="shrink-0 font-mono text-[10px] text-ghost">/{integration.namespace}</span>
                </button>
                <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => setToDelete(integration)} aria-label={`Delete ${integration.name}`}>
                  <Trash2 size={11} />
                </button>
              </div>
              {open && (
                <>

              <div className="flex items-center justify-between px-1 pt-1">
                <span className="text-[10px] uppercase tracking-wide text-ghost">Inbound mocks</span>
                <button className="text-[10px] text-faint hover:text-fg" onClick={() => addEndpoint(integration)}>+ endpoint</button>
              </div>
              {endpoints.map((endpoint) => {
                const active = selection?.kind === 'endpoint' && selection.id === endpoint.id
                const url = `${mockBase}/${integration.namespace}${endpoint.path}`
                const scenario = endpoint.scenarios.find((item) => item.id === endpoint.activeScenarioId)
                return (
                  <div key={endpoint.id} className={cx('group rounded px-1.5 py-1', active ? 'bg-act-soft' : 'hover:bg-raised')}>
                    <button onClick={() => onSelect({ kind: 'endpoint', id: endpoint.id })} className="flex w-full min-w-0 items-center gap-1.5 text-left">
                      <span className="w-11 shrink-0 font-mono text-[10px] text-[#93C5FD]">{endpoint.method}</span>
                      <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg" title={url}>
                        <Highlight text={endpoint.path} query={q} />
                      </span>
                    </button>
                    <div className="mt-1 flex items-center gap-1 pl-12">
                      <select
                        className="h-6 min-w-0 flex-1 rounded border border-line bg-base px-1 text-[11px] text-fg"
                        value={endpoint.activeScenarioId}
                        onChange={(event) => void run(() => sandboxApi.activate(endpoint.id, event.target.value), `${endpoint.path} → ${endpoint.scenarios.find((item) => item.id === event.target.value)?.name}`)}
                        aria-label={`Active scenario of ${endpoint.method} ${endpoint.path}`}
                      >
                        {endpoint.scenarios.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.mode === 'close' ? 'drop' : item.status} · {item.name}
                          </option>
                        ))}
                      </select>
                      {scenario && <Pill tone={scenario.mode === 'close' ? 'danger' : statusTone(scenario.status)}>{scenario.mode === 'close' ? 'drop' : scenario.status}</Pill>}
                      <button className="icon-btn h-6 w-6" onClick={() => void copyText(url, 'Mock URL copied')} title={`Copy ${url}`} aria-label="Copy mock URL">
                        <Copy size={11} />
                      </button>
                    </div>
                  </div>
                )
              })}

              <div className="flex items-center justify-between px-1 pt-2">
                <span className="text-[10px] uppercase tracking-wide text-ghost">HTTP requests</span>
                <button className="text-[10px] text-faint hover:text-fg" onClick={() => addRequest(integration)}>+ request</button>
              </div>
              {requests.map((request) => {
                const active = selection?.kind === 'request' && selection.id === request.id
                return (
                  <button
                    key={request.id}
                    onClick={() => onSelect({ kind: 'request', id: request.id })}
                    className={cx('flex w-full min-w-0 items-center gap-1.5 rounded px-1.5 py-1.5 text-left', active ? 'bg-act-soft' : 'hover:bg-raised')}
                    title={`${request.method} ${request.url}`}
                  >
                    <span className={cx('w-11 shrink-0 font-mono text-[10px] font-semibold', METHOD_TINT[request.method] ?? 'text-muted')}>{request.method}</span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-fg">
                      <Highlight text={request.name} query={q} />
                    </span>
                  </button>
                )
              })}
                </>
              )}
            </section>
          )
        })}
      </div>

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete integration"
        confirmLabel="Delete"
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const target = toDelete
          setToDelete(null)
          if (target) void run(() => sandboxApi.deleteIntegration(target.id), `${target.name} deleted`, () => onSelect(null))
        }}
      >
        Delete <span className="text-fg">{toDelete?.name}</span> with its {state?.endpoints.filter((item) => item.integrationId === toDelete?.id).length ?? 0} endpoint(s) and {state?.requests.filter((item) => item.integrationId === toDelete?.id).length ?? 0} request(s)? Calls to /mock/{toDelete?.namespace}/… start returning 404.
      </ConfirmDialog>
      {environmentsOpen && state && <EnvironmentsDialog state={state} onChange={onChange} onClose={() => setEnvironmentsOpen(false)} />}
    </SidePanel>
  )
}

function NewIntegration({ onSubmit, onCancel }: { onSubmit: (input: { name: string; namespace: string; description?: string }) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [namespace, setNamespace] = useState('')
  const [touched, setTouched] = useState(false)
  const slug = touched ? namespace : name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 63)
  const error = slug && !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(slug) ? 'Namespace: lowercase letters, digits, "-" or "_"' : null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() && slug && !error) onSubmit({ name: name.trim(), namespace: slug })
  }
  return (
    <form onSubmit={submit} className="space-y-1.5 rounded border border-line bg-base p-2" onKeyDown={(event) => event.key === 'Escape' && onCancel()}>
      <input className="input" placeholder="External system name" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      <div className="flex items-center gap-1 font-mono text-[11px] text-faint">
        /mock/
        <input className="input flex-1 font-mono" value={slug} onChange={(event) => (setTouched(true), setNamespace(event.target.value.toLowerCase()))} placeholder="namespace" spellCheck={false} />
      </div>
      {error && <p className="text-[11px] text-[#FCA5A5]">{error}</p>}
      <button type="submit" className="btn btn-primary w-full justify-center" disabled={!name.trim() || !slug || Boolean(error)}>Create integration</button>
    </form>
  )
}
