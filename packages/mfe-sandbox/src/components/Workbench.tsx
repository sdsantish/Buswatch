import { useEffect, useState, type ReactNode } from 'react'
import { Braces, Check, Copy, CopyPlus, Plus, Save, Send, Trash2 } from 'lucide-react'
import { copyText, formatBytes, formatDateTime, toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, Pill, cx } from '@buswatch/shared-sdk/ui'
import {
  MOCK_METHODS,
  STATUS_CODES,
  WEBHOOK_METHODS,
  formatJson,
  headersToText,
  newScenario,
  sandboxApi,
  statusTone,
  textToHeaders,
  type MockEndpoint,
  type SandboxState,
  type Scenario,
  type TrafficEntry,
  type WebhookTemplate,
} from '../api'

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-line px-3 py-2.5">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="label">{title}</span>
        {action}
      </div>
      {children}
    </section>
  )
}

function BodyEditor({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[11px] text-muted">{label}</span>
        <button
          className="btn btn-ghost h-6 px-1.5 text-[11px]"
          onClick={() => {
            const formatted = formatJson(value)
            if (formatted === null) toast.warning('Not valid JSON', { description: 'Templates such as {{request.body.amount}} outside quotes cannot be formatted.' })
            else onChange(formatted)
          }}
        >
          <Braces size={11} /> Format JSON
        </button>
      </div>
      <textarea className="input h-[150px] resize-y py-1.5 font-mono text-[11px]" value={value} onChange={(event) => onChange(event.target.value)} spellCheck={false} aria-label={label} />
    </div>
  )
}

export function EndpointEditor({ endpoint, namespace, mockBase, onChange }: { endpoint: MockEndpoint; namespace: string; mockBase: string; onChange: (next: SandboxState) => void }) {
  const [draft, setDraft] = useState(endpoint)
  const [scenarioId, setScenarioId] = useState(endpoint.activeScenarioId)
  const [headersText, setHeadersText] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    setDraft(endpoint)
    setScenarioId((current) => (endpoint.scenarios.some((item) => item.id === current) ? current : endpoint.activeScenarioId))
  }, [endpoint])

  const scenario = draft.scenarios.find((item) => item.id === scenarioId) ?? draft.scenarios[0]
  useEffect(() => setHeadersText(headersToText(scenario.headers)), [scenario.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = textToHeaders(headersText)
  const dirty = JSON.stringify({ ...draft, scenarios: draft.scenarios.map((item) => (item.id === scenario.id ? { ...item, headers: parsed.headers } : item)) }) !== JSON.stringify(endpoint)
  const pathError = /^\/[A-Za-z0-9._~:@!$&'()*+,;=/-]*$/.test(draft.path) ? null : 'Path must start with "/"'
  const url = `${mockBase}/${namespace}${draft.path}`

  const updateScenario = (patch: Partial<Scenario>) => setDraft((current) => ({ ...current, scenarios: current.scenarios.map((item) => (item.id === scenario.id ? { ...item, ...patch } : item)) }))

  const save = async () => {
    if (parsed.error || pathError) return
    setBusy(true)
    try {
      const payload = { ...draft, scenarios: draft.scenarios.map((item) => (item.id === scenario.id ? { ...item, headers: parsed.headers } : item)) }
      const { id: _id, createdAt: _createdAt, ...input } = payload
      onChange(await sandboxApi.updateEndpoint(endpoint.id, input))
      toast.success(`${draft.method} ${draft.path} saved`)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const addScenario = (copyOf?: Scenario) => {
    const created = copyOf ? { ...copyOf, id: crypto.randomUUID().slice(0, 8), name: `${copyOf.name} copy`, headers: parsed.headers } : newScenario('Server failure 500', 500)
    setDraft((current) => ({ ...current, scenarios: [...current.scenarios, created] }))
    setScenarioId(created.id)
  }

  const removeScenario = () => {
    if (draft.scenarios.length === 1) return toast.warning('An endpoint needs at least one scenario')
    const remaining = draft.scenarios.filter((item) => item.id !== scenario.id)
    setDraft((current) => ({ ...current, scenarios: remaining, activeScenarioId: current.activeScenarioId === scenario.id ? remaining[0].id : current.activeScenarioId }))
    setScenarioId(remaining[0].id)
  }

  return (
    <div onKeyDown={(event) => (event.ctrlKey || event.metaKey) && event.key === 's' && (event.preventDefault(), void save())}>
      <Section
        title="Mock endpoint"
        action={
          <button className="icon-btn h-6 w-6" onClick={() => setConfirmDelete(true)} aria-label="Delete endpoint">
            <Trash2 size={12} />
          </button>
        }
      >
        <div className="flex gap-1.5">
          <select className="input w-[96px] font-mono" value={draft.method} onChange={(event) => setDraft({ ...draft, method: event.target.value as MockEndpoint['method'] })} aria-label="Method">
            {MOCK_METHODS.map((method) => <option key={method}>{method}</option>)}
          </select>
          <input className="input flex-1 font-mono" value={draft.path} onChange={(event) => setDraft({ ...draft, path: event.target.value })} placeholder="/v1/resource/:id" spellCheck={false} aria-label="Path" />
        </div>
        {pathError && <p className="mt-1 text-[11px] text-[#FCA5A5]">{pathError}</p>}
        <button className="mt-1.5 flex w-full items-center gap-1 truncate font-mono text-[10px] text-faint hover:text-fg" onClick={() => void copyText(url, 'Mock URL copied')} title="Copy URL">
          <Copy size={10} className="shrink-0" /> {url}
        </button>
        <p className="mt-1 text-[10px] text-ghost">:param matches one segment, * the rest. Body and headers accept {'{{request.params.id}}'}, {'{{request.query.x}}'}, {'{{request.headers.x}}'}, {'{{request.body.a.b}}'}, {'{{uuid}}'}, {'{{now}}'}, {'{{now+5m}}'}.</p>
      </Section>

      <Section
        title="Scenarios"
        action={
          <span className="flex gap-0.5">
            <button className="icon-btn h-6 w-6" onClick={() => addScenario()} title="New scenario" aria-label="New scenario">
              <Plus size={12} />
            </button>
            <button className="icon-btn h-6 w-6" onClick={() => addScenario(scenario)} title="Duplicate scenario" aria-label="Duplicate scenario">
              <CopyPlus size={12} />
            </button>
            <button className="icon-btn h-6 w-6" onClick={removeScenario} title="Delete scenario" aria-label="Delete scenario">
              <Trash2 size={12} />
            </button>
          </span>
        }
      >
        <div className="space-y-0.5">
          {draft.scenarios.map((item) => (
            <div key={item.id} className={cx('flex items-center gap-1.5 rounded px-1.5 py-1', item.id === scenario.id ? 'bg-raised' : 'hover:bg-raised')}>
              <button className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => setScenarioId(item.id)}>
                <Pill tone={item.mode === 'close' ? 'danger' : statusTone(item.status)}>{item.mode === 'close' ? 'drop' : item.status}</Pill>
                <span className="truncate text-xs text-fg">{item.name}</span>
                {item.latencyMs > 0 && <span className="font-mono text-[10px] text-faint">{item.latencyMs} ms</span>}
              </button>
              {item.id === draft.activeScenarioId ? (
                <Pill tone="ok">
                  <Check size={9} /> active
                </Pill>
              ) : (
                <button className="text-[10px] text-faint hover:text-fg" onClick={() => setDraft({ ...draft, activeScenarioId: item.id })}>
                  activate
                </button>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title={`Response · ${scenario.name}`}>
        <div className="space-y-2">
          <input className="input" value={scenario.name} onChange={(event) => updateScenario({ name: event.target.value })} aria-label="Scenario name" />
          <div className="grid grid-cols-3 gap-1.5">
            <select className="input font-mono" value={scenario.status} onChange={(event) => updateScenario({ status: Number(event.target.value) })} aria-label="Status code" disabled={scenario.mode === 'close'}>
              {[...new Set([...STATUS_CODES, scenario.status])].sort((a, b) => a - b).map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
            <input
              className="input font-mono"
              type="number"
              min={0}
              max={30000}
              step={100}
              value={scenario.latencyMs}
              onChange={(event) => updateScenario({ latencyMs: Math.max(0, Math.min(300_000, Number(event.target.value) || 0)) })}
              aria-label="Latency (ms)"
              title="Simulated latency (ms)"
            />
            <select className="input" value={scenario.mode} onChange={(event) => updateScenario({ mode: event.target.value as Scenario['mode'] })} aria-label="Mode" title="close: waits the latency and drops the connection without an HTTP response">
              <option value="respond">Respond</option>
              <option value="close">Drop connection</option>
            </select>
          </div>
          <textarea
            className="input h-[56px] resize-none py-1.5 font-mono text-[11px]"
            value={headersText}
            onChange={(event) => setHeadersText(event.target.value)}
            placeholder={'Response headers\ncontent-type: application/json'}
            spellCheck={false}
            aria-label="Response headers"
            disabled={scenario.mode === 'close'}
          />
          {parsed.error && <p className="text-[11px] text-[#FCA5A5]">{parsed.error}</p>}
          {scenario.mode === 'respond' && <BodyEditor value={scenario.body} onChange={(body) => updateScenario({ body })} label="Response body" />}
          <button className="btn btn-primary w-full justify-center" onClick={() => void save()} disabled={busy || !dirty || Boolean(parsed.error) || Boolean(pathError)} title="Ctrl+S">
            <Save size={12} /> {dirty ? 'Save endpoint' : 'Saved'}
          </button>
        </div>
      </Section>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete endpoint"
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false)
          sandboxApi
            .deleteEndpoint(endpoint.id)
            .then((next) => (onChange(next), toast.success(`${endpoint.method} ${endpoint.path} deleted`)))
            .catch((failure: unknown) => toast.error(failure instanceof Error ? failure.message : String(failure)))
        }}
      >
        Delete <span className="font-mono text-fg">{endpoint.method} {endpoint.path}</span> and its {endpoint.scenarios.length} scenario(s)?
      </ConfirmDialog>
    </div>
  )
}

export function WebhookEditor({ webhook, onChange }: { webhook: WebhookTemplate; onChange: (next: SandboxState) => void }) {
  const [draft, setDraft] = useState(webhook)
  const [headersText, setHeadersText] = useState(headersToText(webhook.headers))
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<TrafficEntry | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    setDraft(webhook)
    setHeadersText(headersToText(webhook.headers))
  }, [webhook])
  useEffect(() => setResult(null), [webhook.id])

  const parsed = textToHeaders(headersText)
  const urlError = /^https?:\/\/\S+$/.test(draft.url) ? null : 'URL must be http(s)'
  const dirty = JSON.stringify({ ...draft, headers: parsed.headers }) !== JSON.stringify(webhook)
  const input = () => {
    const { id: _id, createdAt: _createdAt, ...rest } = { ...draft, headers: parsed.headers }
    return rest
  }

  const save = async () => {
    setBusy(true)
    try {
      onChange(await sandboxApi.updateWebhook(webhook.id, input()))
      toast.success(`${draft.name} saved`)
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const sendNow = async () => {
    setBusy(true)
    try {
      const entry = await sandboxApi.dispatch({ webhookId: webhook.id, method: draft.method, url: draft.url, headers: parsed.headers, body: draft.body })
      setResult(entry)
      if (entry.error) toast.error(`${draft.name} failed`, { description: entry.error })
      else toast.success(`${draft.name} → ${entry.status}`, { description: `${entry.durationMs} ms` })
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  const blocked = Boolean(parsed.error) || Boolean(urlError) || busy

  return (
    <div>
      <Section
        title="Outbound webhook"
        action={
          <button className="icon-btn h-6 w-6" onClick={() => setConfirmDelete(true)} aria-label="Delete webhook">
            <Trash2 size={12} />
          </button>
        }
      >
        <div className="space-y-2">
          <input className="input" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} aria-label="Webhook name" />
          <div className="flex gap-1.5">
            <select className="input w-[90px] font-mono" value={draft.method} onChange={(event) => setDraft({ ...draft, method: event.target.value as WebhookTemplate['method'] })} aria-label="Method">
              {WEBHOOK_METHODS.map((method) => <option key={method}>{method}</option>)}
            </select>
            <input className="input flex-1 font-mono" value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} placeholder="http://localhost:8080/api/webhooks/incoming" spellCheck={false} aria-label="Target URL" />
          </div>
          {urlError && <p className="text-[11px] text-[#FCA5A5]">{urlError}</p>}
          <textarea className="input h-[64px] resize-y py-1.5 font-mono text-[11px]" value={headersText} onChange={(event) => setHeadersText(event.target.value)} placeholder={'Headers\nX-Signature: …'} spellCheck={false} aria-label="Headers" />
          {parsed.error && <p className="text-[11px] text-[#FCA5A5]">{parsed.error}</p>}
          {draft.method !== 'GET' && <BodyEditor value={draft.body} onChange={(body) => setDraft({ ...draft, body })} label="Payload" />}
          <div className="flex gap-1.5">
            <button className="btn btn-primary flex-1 justify-center" onClick={() => void sendNow()} disabled={blocked}>
              <Send size={12} className={cx(busy && 'animate-pulse')} /> Send webhook
            </button>
            <button className="btn" onClick={() => void save()} disabled={blocked || !dirty}>
              <Save size={12} /> {dirty ? 'Save' : 'Saved'}
            </button>
          </div>
          <p className="text-[10px] text-ghost">Sent from the backend (no CORS). {'{{uuid}}'}, {'{{now}}'}, {'{{now+5m}}'} and {'{{timestamp}}'} are rendered on every send.</p>
        </div>
      </Section>
      {result && <ExchangeView entry={result} />}
      <ConfirmDialog
        open={confirmDelete}
        title="Delete webhook"
        confirmLabel="Delete"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false)
          sandboxApi
            .deleteWebhook(webhook.id)
            .then((next) => (onChange(next), toast.success(`${webhook.name} deleted`)))
            .catch((failure: unknown) => toast.error(failure instanceof Error ? failure.message : String(failure)))
        }}
      >
        Delete the webhook template <span className="text-fg">{webhook.name}</span>?
      </ConfirmDialog>
    </div>
  )
}

function HeaderList({ values }: { values?: Record<string, string> }) {
  const entries = Object.entries(values ?? {})
  if (!entries.length) return <p className="text-[11px] text-faint">None.</p>
  return (
    <div className="space-y-0.5 font-mono text-[11px]">
      {entries.map(([key, value]) => (
        <div key={key} className="flex min-w-0 gap-2">
          <span className="shrink-0 text-[#93C5FD]">{key}:</span>
          <span className="min-w-0 break-all text-fg">{value}</span>
        </div>
      ))}
    </div>
  )
}

function Body({ text }: { text?: string }) {
  if (!text) return <p className="text-[11px] text-faint">Empty.</p>
  const formatted = formatJson(text) ?? text
  return (
    <div className="relative">
      <pre className="max-h-[300px] overflow-auto whitespace-pre-wrap break-all rounded border border-line bg-base p-2 font-mono text-[11px] text-fg">{formatted}</pre>
      <button className="icon-btn absolute right-1 top-1 h-5 w-5" onClick={() => void copyText(text, 'Body copied')} aria-label="Copy body">
        <Copy size={10} />
      </button>
    </div>
  )
}

export function ExchangeView({ entry }: { entry: TrafficEntry }) {
  const [tab, setTab] = useState<'request' | 'response'>('response')
  return (
    <>
      <div className="space-y-1 border-b border-line px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted">{entry.method}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg" title={entry.url}>{entry.url}</span>
          <Pill tone={statusTone(entry.status)}>{entry.status || 'ERR'}</Pill>
        </div>
        <p className="font-mono text-[10px] text-faint">
          {entry.direction} · {formatDateTime(entry.at)} · {entry.durationMs} ms{entry.latencyMs !== undefined ? ` (${entry.latencyMs} ms simulated)` : ''} · {entry.source}
        </p>
        {entry.error && <p className="text-[11px] text-[#FCA5A5]">{entry.error}</p>}
      </div>
      <div className="flex gap-1 px-3 pt-2" role="tablist">
        {(['request', 'response'] as const).map((item) => (
          <button key={item} role="tab" aria-selected={tab === item} className={cx('btn btn-ghost h-6 px-2 text-[11px] capitalize', tab === item && 'bg-raised text-fg')} onClick={() => setTab(item)}>
            {item}
          </button>
        ))}
      </div>
      <Section title="Headers">
        <HeaderList values={tab === 'request' ? entry.requestHeaders : entry.responseHeaders} />
      </Section>
      <Section title={`Body${tab === 'request' && entry.requestBody ? ` · ${formatBytes(new Blob([entry.requestBody]).size)}` : tab === 'response' && entry.responseBody ? ` · ${formatBytes(new Blob([entry.responseBody]).size)}` : ''}`}>
        <Body text={tab === 'request' ? entry.requestBody : entry.responseBody} />
      </Section>
    </>
  )
}
