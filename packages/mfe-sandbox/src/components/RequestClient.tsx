import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, Braces, Copy, CopyPlus, History, Loader2, Save, Send, Terminal, Trash2 } from 'lucide-react'
import { copyText, formatBytes, formatDateTime, formatTimeMs, toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, EmptyState, Pill, cx } from '@buswatch/shared-sdk/ui'
import {
  BODY_MODES,
  HTTP_METHODS,
  folderPath,
  formatJson,
  sandboxApi,
  statusTone,
  urlParams,
  variablesIn,
  withParams,
  type Environment,
  type HttpRequest,
  type RequestInput,
  type SandboxState,
  type TrafficEntry,
} from '../api'
import { KeyValueTable } from './KeyValueTable'

type RequestTab = 'params' | 'headers' | 'body' | 'auth' | 'settings'
type ResponseTab = 'body' | 'headers' | 'sent' | 'curl'

const METHOD_COLOR: Record<string, string> = {
  GET: 'text-ok',
  POST: 'text-warn',
  PUT: 'text-[#93C5FD]',
  PATCH: 'text-[#C4B5FD]',
  DELETE: 'text-[#FCA5A5]',
  HEAD: 'text-muted',
  OPTIONS: 'text-muted',
}

const toInput = (request: HttpRequest): RequestInput => {
  const { id: _id, createdAt: _createdAt, ...input } = request
  return input
}

function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (value: T) => void; items: Array<{ id: T; label: ReactNode }> }) {
  return (
    <div className="flex gap-0.5 border-b border-line px-3" role="tablist">
      {items.map((item) => (
        <button
          key={item.id}
          role="tab"
          aria-selected={value === item.id}
          onClick={() => onChange(item.id)}
          className={cx('-mb-px flex h-8 items-center gap-1 border-b-2 px-2.5 text-xs', value === item.id ? 'border-act text-fg' : 'border-transparent text-faint hover:text-fg')}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

const count = (value: number) => (value ? <span className="font-mono text-[10px] text-ok">{value}</span> : null)

export function RequestClient({
  request,
  state,
  traffic,
  onChange,
  onDeleted,
  onDuplicated,
}: {
  request: HttpRequest
  state: SandboxState
  /** Every exchange of the traffic log: the ones of this request are its history. */
  traffic: TrafficEntry[]
  onChange: (next: SandboxState) => void
  onDeleted: () => void
  onDuplicated: (id: string) => void
}) {
  const [draft, setDraft] = useState<RequestInput>(() => toInput(request))
  const [tab, setTab] = useState<RequestTab>('params')
  const [responseTab, setResponseTab] = useState<ResponseTab>('body')
  const [pretty, setPretty] = useState(true)
  const [sending, setSending] = useState(false)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<TrafficEntry | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const savedRef = useRef(JSON.stringify(toInput(request)))

  // A different request, or the saved one changed elsewhere: reload the draft only if it had no edits.
  useEffect(() => {
    const saved = JSON.stringify(toInput(request))
    setDraft((current) => (JSON.stringify(current) === savedRef.current ? toInput(request) : current))
    savedRef.current = saved
  }, [request])
  useEffect(() => {
    setDraft(toInput(request))
    savedRef.current = JSON.stringify(toInput(request))
    setResult(traffic.filter((entry) => entry.requestId === request.id).at(-1) ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.id])

  const dirty = JSON.stringify(draft) !== savedRef.current
  const environment: Environment | undefined = state.environments.find((item) => item.id === state.activeEnvironmentId)
  const defined = new Set((environment?.variables ?? []).filter((item) => item.enabled).map((item) => item.key))
  const missing = useMemo(() => variablesIn(JSON.stringify(draft)).filter((name) => !defined.has(name)), [draft, environment]) // eslint-disable-line react-hooks/exhaustive-deps
  const history = traffic.filter((entry) => entry.requestId === request.id).slice(-30).reverse()
  const callers = state.endpoints.flatMap((endpoint) => endpoint.scenarios.filter((scenario) => scenario.callbacks?.some((callback) => callback.requestId === request.id)).map((scenario) => `${endpoint.method} ${endpoint.path} · ${scenario.name}`))

  const patch = (value: Partial<RequestInput>) => setDraft((current) => ({ ...current, ...value }))
  const setUrl = (url: string) => setDraft((current) => ({ ...current, url, params: [...urlParams(url), ...current.params.filter((row) => !row.enabled)] }))
  const setParams = (params: RequestInput['params']) => setDraft((current) => ({ ...current, params, url: withParams(current.url, params) }))

  const save = async () => {
    if (!draft.name.trim()) return toast.warning('The request needs a name')
    setSaving(true)
    try {
      onChange(await sandboxApi.updateRequest(request.id, draft))
      savedRef.current = JSON.stringify(draft)
      toast.success(`${draft.name} saved`)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(false)
    }
  }

  const sendNow = async () => {
    if (sending) return
    setSending(true)
    try {
      const entry = await sandboxApi.send(draft, request.id)
      setResult(entry)
      setResponseTab('body')
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSending(false)
    }
  }

  const duplicate = async () => {
    try {
      const next = await sandboxApi.createRequest({ ...draft, name: `${draft.name} copy` })
      onChange(next)
      const created = next.requests.at(-1)
      if (created) onDuplicated(created.id)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey)) return
    if (event.key === 'Enter') {
      event.preventDefault()
      void sendNow()
    } else if (event.key === 's') {
      event.preventDefault()
      void save()
    }
  }

  const bodyAllowed = draft.method !== 'GET' && draft.method !== 'HEAD'
  const headerCount = draft.headers.filter((row) => row.enabled && row.key).length
  const paramCount = draft.params.filter((row) => row.enabled && row.key).length

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-base" onKeyDown={onKeyDown}>
      {/* Name and actions */}
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <input
          className="min-w-0 flex-1 bg-transparent text-sm font-medium text-fg outline-none placeholder:text-ghost focus:rounded focus:bg-surface focus:px-1.5"
          value={draft.name}
          onChange={(event) => patch({ name: event.target.value })}
          placeholder="Request name"
          aria-label="Request name"
        />
        <select
          className="input h-7 w-auto max-w-[220px] text-[11px]"
          value={draft.folderId ?? ''}
          onChange={(event) => patch({ folderId: event.target.value || null })}
          title="Folder (saved with the request)"
          aria-label="Folder"
        >
          <option value="">No folder</option>
          {state.folders
            .filter((folder) => folder.integrationId === draft.integrationId)
            .map((folder) => ({ id: folder.id, path: folderPath(state.folders, folder.id) }))
            .sort((a, b) => a.path.localeCompare(b.path))
            .map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.path}
              </option>
            ))}
        </select>
        {dirty && <span className="font-mono text-[10px] text-warn">unsaved</span>}
        <span className={cx('rounded border px-1.5 py-0.5 font-mono text-[10px]', environment ? 'border-act-line bg-act-soft text-[#93C5FD]' : 'border-line text-faint')} title="Active environment (change it in the left panel)">
          {environment ? `env · ${environment.name}` : 'no environment'}
        </span>
        <button className="btn h-7" onClick={() => void save()} disabled={saving || !dirty} title="Ctrl+S">
          <Save size={12} /> {dirty ? 'Save' : 'Saved'}
        </button>
        <button className="icon-btn h-7 w-7" onClick={() => void duplicate()} title="Duplicate" aria-label="Duplicate request">
          <CopyPlus size={13} />
        </button>
        <button className="icon-btn h-7 w-7" onClick={() => setConfirmDelete(true)} title="Delete" aria-label="Delete request">
          <Trash2 size={13} />
        </button>
      </div>

      <input
        className="mx-3 mt-2 h-7 rounded border border-transparent bg-transparent px-1.5 text-[11px] text-muted outline-none placeholder:text-ghost hover:border-line focus:border-act-line focus:bg-surface"
        value={draft.description ?? ''}
        onChange={(event) => patch({ description: event.target.value || undefined })}
        placeholder="Add a description…"
        maxLength={2000}
        aria-label="Description"
      />

      {/* Method, URL, send */}
      <div className="flex items-center gap-2 px-3 py-2.5">
        <div className="flex min-w-0 flex-1 overflow-hidden rounded border border-line-strong bg-surface focus-within:border-act-line">
          <select
            className={cx('h-9 w-[104px] shrink-0 border-r border-line bg-transparent px-2 font-mono text-xs font-semibold outline-none', METHOD_COLOR[draft.method])}
            value={draft.method}
            onChange={(event) => patch({ method: event.target.value as RequestInput['method'] })}
            aria-label="Method"
          >
            {HTTP_METHODS.map((method) => (
              <option key={method} value={method} className="bg-surface text-fg">
                {method}
              </option>
            ))}
          </select>
          <input
            className="h-9 min-w-0 flex-1 bg-transparent px-3 font-mono text-xs text-fg outline-none placeholder:text-ghost"
            value={draft.url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="{{baseUrl}}/api/resource"
            spellCheck={false}
            aria-label="URL"
          />
        </div>
        <button className="btn btn-primary h-9 px-4" onClick={() => void sendNow()} disabled={sending} title="Ctrl+Enter">
          {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Send
        </button>
      </div>
      {missing.length > 0 && (
        <div className="mx-3 mb-2 flex items-center gap-1.5 rounded border border-[rgba(245,158,11,0.35)] bg-[rgba(245,158,11,0.08)] px-2 py-1 text-[11px] text-warn">
          <AlertTriangle size={12} className="shrink-0" />
          <span className="min-w-0 truncate">
            Not defined in {environment ? `"${environment.name}"` : 'any active environment'}: {missing.map((name) => `{{${name}}}`).join(', ')} — they are sent literally.
          </span>
        </div>
      )}
      {callers.length > 0 && <p className="mx-3 mb-2 truncate text-[10px] text-faint" title={callers.join('\n')}>Fired as a callback by {callers.join(' · ')}. There, {'{{request.*}}'} is the mocked request.</p>}

      {/* Request editor */}
      <div className="flex min-h-[180px] flex-[1_1_45%] flex-col overflow-hidden border-y border-line bg-surface">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: 'params', label: <>Params {count(paramCount)}</> },
            { id: 'headers', label: <>Headers {count(headerCount)}</> },
            { id: 'body', label: <>Body {bodyAllowed && draft.body.mode !== 'none' ? <span className="font-mono text-[10px] text-ok">●</span> : null}</> },
            { id: 'auth', label: <>Auth {draft.auth.type !== 'none' ? <span className="font-mono text-[10px] text-ok">●</span> : null}</> },
            { id: 'settings', label: 'Settings' },
          ]}
        />
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {tab === 'params' && (
            <>
              <KeyValueTable rows={draft.params} onChange={setParams} label="Query parameters" />
              <p className="mt-1.5 text-[10px] text-ghost">Kept in sync with the URL. Values are sent as typed: {'{{variables}}'} are replaced first.</p>
            </>
          )}
          {tab === 'headers' && (
            <>
              <KeyValueTable rows={draft.headers} onChange={(headers) => patch({ headers })} keyPlaceholder="Header" label="Headers" />
              <p className="mt-1.5 text-[10px] text-ghost">
                Content-Type follows the body type unless you set it. Auth adds its header. Values accept {'{{variables}}'}, {'{{uuid}}'}, {'{{now}}'}, {'{{now+5m}}'}, {'{{timestamp}}'}.
              </p>
            </>
          )}
          {tab === 'body' && (
            <BodyTab draft={draft} allowed={bodyAllowed} onChange={(body) => patch({ body })} />
          )}
          {tab === 'auth' && <AuthTab auth={draft.auth} onChange={(auth) => patch({ auth })} />}
          {tab === 'settings' && (
            <div className="max-w-[420px] space-y-3">
              <label className="flex items-center justify-between gap-3 text-xs text-muted">
                Timeout (ms)
                <input
                  className="input w-[140px] font-mono"
                  inputMode="numeric"
                  placeholder="Sandbox default"
                  value={draft.settings.timeoutMs ?? ''}
                  onChange={(event) => patch({ settings: { ...draft.settings, timeoutMs: event.target.value ? Math.max(100, Math.min(300_000, Number(event.target.value) || 0)) : undefined } })}
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-muted">
                Follow redirects
                <input type="checkbox" className="h-4 w-4 accent-[#3B82F6]" checked={draft.settings.followRedirects} onChange={(event) => patch({ settings: { ...draft.settings, followRedirects: event.target.checked } })} />
              </label>
              <label className="flex items-center justify-between gap-3 text-xs text-muted">
                <span>
                  Verify TLS certificates
                  <span className="block text-[10px] text-ghost">System CAs plus the Buswatch local CA (APIM, Key Vault, Storage HTTPS).</span>
                </span>
                <input type="checkbox" className="h-4 w-4 accent-[#3B82F6]" checked={draft.settings.verifyTls} onChange={(event) => patch({ settings: { ...draft.settings, verifyTls: event.target.checked } })} />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Response */}
      <section className="flex min-h-[200px] flex-[1_1_55%] flex-col overflow-hidden" aria-label="Response">
        <div className="flex items-center gap-3 px-3 py-2">
          <span className="label">Response</span>
          {result && (
            <>
              <Pill tone={statusTone(result.status)}>{result.status ? `${result.status} ${result.statusText ?? ''}`.trim() : 'ERROR'}</Pill>
              <span className="font-mono text-[11px] text-muted" title={result.firstByteMs !== undefined ? `First byte at ${result.firstByteMs} ms` : undefined}>
                {result.durationMs} ms
              </span>
              {result.sizeBytes !== undefined && <span className="font-mono text-[11px] text-muted">{formatBytes(result.sizeBytes)}</span>}
              {result.redirects?.length ? <span className="font-mono text-[10px] text-faint">{result.redirects.length} redirect(s)</span> : null}
              <span className="ml-auto truncate font-mono text-[10px] text-ghost">
                {formatDateTime(result.at)}
                {result.environment ? ` · env ${result.environment}` : ''}
              </span>
            </>
          )}
          <div className="relative ml-auto">
            <button className="btn btn-ghost h-6 px-2 text-[11px]" onClick={() => setHistoryOpen((value) => !value)} disabled={!history.length} aria-expanded={historyOpen}>
              <History size={11} /> History {history.length ? `(${history.length})` : ''}
            </button>
            {historyOpen && history.length > 0 && (
              <div className="absolute right-0 top-7 z-20 max-h-[260px] w-[320px] overflow-y-auto rounded border border-line-strong bg-surface py-1 shadow-2xl" onMouseLeave={() => setHistoryOpen(false)}>
                {history.map((entry) => (
                  <button
                    key={entry.id}
                    className={cx('flex w-full items-center gap-2 px-2 py-1 text-left text-[11px] hover:bg-raised', result?.id === entry.id && 'bg-act-soft')}
                    onClick={() => {
                      setResult(entry)
                      setHistoryOpen(false)
                    }}
                  >
                    <span className="font-mono text-[10px] text-faint">{formatTimeMs(entry.at)}</span>
                    <Pill tone={statusTone(entry.status)}>{entry.status || 'ERR'}</Pill>
                    <span className="font-mono text-[10px] text-muted">{entry.durationMs} ms</span>
                    <span className="min-w-0 flex-1 truncate text-faint">{entry.source}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        {!result ? (
          <EmptyState icon={<Send size={18} />} title={sending ? 'Sending…' : 'Send the request'}>
            Sent from the Buswatch backend: no CORS, and localhost is this machine. Ctrl+Enter sends, Ctrl+S saves.
          </EmptyState>
        ) : (
          <>
            {result.error && (
              <div className="mx-3 mb-2 rounded border border-[rgba(248,113,113,0.35)] bg-[rgba(248,113,113,0.08)] px-2 py-1.5 text-[11px] text-[#FCA5A5]">{result.error}</div>
            )}
            <Tabs
              value={responseTab}
              onChange={setResponseTab}
              items={[
                { id: 'body', label: 'Body' },
                { id: 'headers', label: <>Headers {count(Object.keys(result.responseHeaders ?? {}).length)}</> },
                { id: 'sent', label: 'Request sent' },
                { id: 'curl', label: 'cURL' },
              ]}
            />
            <div className="min-h-0 flex-1 overflow-auto p-3">
              {responseTab === 'body' && <ResponseBody text={result.responseBody} pretty={pretty} onPretty={setPretty} truncated={result.truncated} />}
              {responseTab === 'headers' && <HeaderList values={result.responseHeaders} extra={result.remoteAddress ? { 'remote address': result.remoteAddress, 'http version': result.httpVersion ?? '' } : undefined} />}
              {responseTab === 'sent' && (
                <div className="space-y-3">
                  <p className="break-all font-mono text-[11px] text-fg">
                    <span className={cx('mr-2 font-semibold', METHOD_COLOR[result.method])}>{result.method}</span>
                    {result.url}
                  </p>
                  {result.unresolved?.length ? <p className="text-[11px] text-warn">Unresolved: {result.unresolved.map((name) => `{{${name}}}`).join(', ')}</p> : null}
                  {result.redirects?.length ? <p className="font-mono text-[10px] text-faint">Redirected to {result.redirects.join(' → ')}</p> : null}
                  <HeaderList values={result.requestHeaders} />
                  <ResponseBody text={result.requestBody} pretty={pretty} onPretty={setPretty} />
                </div>
              )}
              {responseTab === 'curl' && (
                <div className="relative">
                  <pre className="overflow-auto whitespace-pre-wrap break-all rounded border border-line bg-surface p-2 font-mono text-[11px] text-fg">{result.curl ?? '—'}</pre>
                  {result.curl && (
                    <button className="btn absolute right-1.5 top-1.5 h-6 px-2 text-[11px]" onClick={() => void copyText(result.curl!, 'cURL copied')}>
                      <Terminal size={11} /> Copy
                    </button>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete request"
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false)
          sandboxApi
            .deleteRequest(request.id)
            .then((next) => {
              onChange(next)
              onDeleted()
              toast.success(`${request.name} deleted`)
            })
            .catch((failure: unknown) => toast.error(failure instanceof Error ? failure.message : String(failure)))
        }}
      >
        Delete <span className="text-fg">{request.name}</span>?{callers.length ? ` It is also removed from the callbacks of ${callers.length} scenario(s).` : ''}
      </ConfirmDialog>
    </main>
  )
}

function BodyTab({ draft, allowed, onChange }: { draft: RequestInput; allowed: boolean; onChange: (body: RequestInput['body']) => void }) {
  if (!allowed) return <p className="text-xs text-faint">{draft.method} requests have no body.</p>
  const body = draft.body
  return (
    <div className="flex h-full min-h-[140px] flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        {BODY_MODES.map((mode) => (
          <label key={mode.id} className="flex cursor-pointer items-center gap-1.5 text-xs text-muted">
            <input type="radio" className="accent-[#3B82F6]" name="body-mode" checked={body.mode === mode.id} onChange={() => onChange({ ...body, mode: mode.id })} />
            {mode.label}
          </label>
        ))}
        {body.mode === 'json' && (
          <button
            className="btn btn-ghost ml-auto h-6 px-1.5 text-[11px]"
            onClick={() => {
              const formatted = formatJson(body.raw)
              if (formatted === null) toast.warning('Not valid JSON', { description: 'A {{variable}} outside quotes cannot be formatted.' })
              else onChange({ ...body, raw: formatted })
            }}
          >
            <Braces size={11} /> Format
          </button>
        )}
      </div>
      {body.mode === 'none' && <p className="text-xs text-faint">No body is sent.</p>}
      {(body.mode === 'json' || body.mode === 'text' || body.mode === 'xml') && (
        <textarea
          className="input min-h-[120px] flex-1 resize-none py-2 font-mono text-[11px] leading-[17px]"
          value={body.raw}
          onChange={(event) => onChange({ ...body, raw: event.target.value })}
          spellCheck={false}
          placeholder={body.mode === 'json' ? '{\n  "id": "{{uuid}}"\n}' : ''}
          aria-label="Body"
        />
      )}
      {body.mode === 'urlencoded' && <KeyValueTable rows={body.form} onChange={(form) => onChange({ ...body, form })} label="Form fields" />}
    </div>
  )
}

function AuthTab({ auth, onChange }: { auth: RequestInput['auth']; onChange: (auth: RequestInput['auth']) => void }) {
  const field = (label: string, key: 'token' | 'username' | 'password' | 'key' | 'value', placeholder = '', secret = false) => (
    <label className="block space-y-1 text-[11px] text-faint">
      {label}
      <input className="input font-mono" type={secret ? 'password' : 'text'} value={auth[key] ?? ''} placeholder={placeholder} onChange={(event) => onChange({ ...auth, [key]: event.target.value })} spellCheck={false} />
    </label>
  )
  return (
    <div className="max-w-[460px] space-y-3">
      <select className="input w-[200px]" value={auth.type} onChange={(event) => onChange({ ...auth, type: event.target.value as RequestInput['auth']['type'] })} aria-label="Auth type">
        <option value="none">No auth</option>
        <option value="bearer">Bearer token</option>
        <option value="basic">Basic auth</option>
        <option value="apikey">API key</option>
      </select>
      {auth.type === 'bearer' && field('Token', 'token', '{{token}}')}
      {auth.type === 'basic' && (
        <>
          {field('Username', 'username')}
          {field('Password', 'password', '', true)}
        </>
      )}
      {auth.type === 'apikey' && (
        <>
          {field('Key', 'key', 'x-api-key')}
          {field('Value', 'value', '{{apiKey}}')}
          <label className="flex items-center gap-2 text-[11px] text-faint">
            Add to
            <select className="input w-[120px]" value={auth.addTo ?? 'header'} onChange={(event) => onChange({ ...auth, addTo: event.target.value as 'header' | 'query' })}>
              <option value="header">Header</option>
              <option value="query">Query</option>
            </select>
          </label>
        </>
      )}
      <p className="text-[10px] text-ghost">Values accept {'{{variables}}'}; keep secrets in an environment instead of the request.</p>
    </div>
  )
}

function HeaderList({ values, extra }: { values?: Record<string, string>; extra?: Record<string, string> }) {
  const entries = Object.entries(values ?? {})
  if (!entries.length) return <p className="text-[11px] text-faint">No headers.</p>
  return (
    <div className="overflow-hidden rounded border border-line">
      {[...entries, ...Object.entries(extra ?? {}).filter(([, value]) => value)].map(([key, value]) => (
        <div key={key} className="grid grid-cols-[minmax(120px,1fr)_minmax(0,3fr)] border-b border-line font-mono text-[11px] last:border-b-0">
          <span className="truncate border-r border-line bg-surface px-2 py-1 text-[#93C5FD]" title={key}>{key}</span>
          <span className="break-all px-2 py-1 text-fg">{value}</span>
        </div>
      ))}
    </div>
  )
}

function ResponseBody({ text, pretty, onPretty, truncated }: { text?: string; pretty: boolean; onPretty: (value: boolean) => void; truncated?: boolean }) {
  if (!text) return <p className="text-[11px] text-faint">Empty body.</p>
  const formatted = pretty ? formatJson(text) : null
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1">
        <button className={cx('btn btn-ghost h-6 px-2 text-[11px]', pretty && 'bg-raised text-fg')} onClick={() => onPretty(true)}>
          Pretty
        </button>
        <button className={cx('btn btn-ghost h-6 px-2 text-[11px]', !pretty && 'bg-raised text-fg')} onClick={() => onPretty(false)}>
          Raw
        </button>
        {pretty && formatted === null && <span className="text-[10px] text-ghost">not JSON: shown as is</span>}
        {truncated && <span className="text-[10px] text-warn">truncated at 5 MB</span>}
        <button className="btn btn-ghost ml-auto h-6 px-2 text-[11px]" onClick={() => void copyText(text, 'Body copied')}>
          <Copy size={11} /> Copy
        </button>
      </div>
      <pre className="overflow-auto whitespace-pre-wrap break-all rounded border border-line bg-surface p-2 font-mono text-[11px] leading-[17px] text-fg">{formatted ?? text}</pre>
    </div>
  )
}
