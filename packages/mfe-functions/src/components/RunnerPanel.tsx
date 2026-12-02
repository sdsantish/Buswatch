import { useEffect, useState } from 'react'
import { Copy, History, Play, Trash2 } from 'lucide-react'
import { copyText, formatBytes, formatTimeMs, toast, validateJson, type TraceContext } from '@buswatch/shared-sdk'
import { EmptyState, Pill, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { functionsApi, type FunctionHost, type FunctionSummary, type InvocationResult } from '../api'

export interface HistoryEntry {
  id: string
  at: string
  hostId: string
  hostName: string
  functionName: string
  /** "ADMIN" para /admin/functions/{name}; el método HTTP en las funciones HTTP. */
  method: string
  path: string
  result: InvocationResult
}

const TRACE_HEADER = 'x-correlation-id'

function parseHeaders(text: string): { headers: Record<string, string>; error?: string } {
  const headers: Record<string, string> = {}
  for (const [index, raw] of text.split('\n').entries()) {
    const line = raw.trim()
    if (!line) continue
    const colon = line.indexOf(':')
    if (colon <= 0) return { headers, error: `Line ${index + 1}: expected "Name: value"` }
    headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim()
  }
  return { headers }
}

function statusTone(code: number) {
  if (code === 0 || code >= 500) return 'danger' as const
  if (code >= 400) return 'warn' as const
  return 'ok' as const
}

export function RunnerPanel({
  host,
  fn,
  running,
  trace,
  history,
  onRecord,
  onClearHistory,
}: {
  host: FunctionHost | null
  fn: FunctionSummary | null
  running: boolean
  trace: TraceContext | null
  history: HistoryEntry[]
  onRecord: (entry: HistoryEntry) => void
  onClearHistory: () => void
}) {
  const isHttp = fn?.trigger === 'HTTP'
  const methods = fn?.details.methods?.length ? fn.details.methods : ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
  const [method, setMethod] = useState('GET')
  const [path, setPath] = useState('')
  const [headersText, setHeadersText] = useState('')
  const [body, setBody] = useState('')
  const [sendTrace, setSendTrace] = useState(true)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState<HistoryEntry | null>(null)
  const [tab, setTab] = useState<'body' | 'headers'>('body')

  // Cada función arranca con su ruta/método y la última respuesta que tuvo en esta sesión.
  useEffect(() => {
    if (!fn) return
    setMethod(fn.details.methods?.includes('POST') ? 'POST' : (fn.details.methods?.[0] ?? 'GET'))
    // Los segmentos opcionales ({id?}) se quitan; los obligatorios quedan para completarlos.
    setPath((fn.details.route ?? '').replace(/\/\{[^}]+\?\}/g, ''))
    setBody('')
    setShown(history.find((entry) => entry.hostId === host?.id && entry.functionName === fn.name) ?? null)
    // history solo se consulta al cambiar de función.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fn?.name, host?.id])

  if (!host || !fn) {
    return (
      <SidePanel id="functions.RunnerPanel" side="right" defaultWidth={420} className="flex flex-col bg-surface">
        <EmptyState icon={<Play size={18} />} title="Pick a function">
          Select a trigger card to invoke it and inspect the response.
        </EmptyState>
        <HistoryList history={history} shown={shown} onShow={setShown} onClear={onClearHistory} />
      </SidePanel>
    )
  }

  const parsedHeaders = parseHeaders(headersText)
  const bodyIsJson = body.trim().startsWith('{') || body.trim().startsWith('[')
  const jsonCheck = bodyIsJson ? validateJson(body) : ({ ok: true } as const)
  const hasBody = isHttp ? !['GET', 'HEAD'].includes(method) : fn.trigger !== 'Timer'
  const blocked = !running || Boolean(parsedHeaders.error) || (isHttp && !path.startsWith('/'))

  const run = async () => {
    if (blocked) return
    setBusy(true)
    try {
      let result: InvocationResult
      if (isHttp) {
        const headers = { ...parsedHeaders.headers }
        if (trace && sendTrace && !Object.keys(headers).some((key) => key.toLowerCase() === TRACE_HEADER)) headers[TRACE_HEADER] = trace.correlationId
        if (hasBody && body && !Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
          headers['content-type'] = bodyIsJson && jsonCheck.ok ? 'application/json' : 'text/plain'
        }
        result = await functionsApi.invokeHttp(host, method, path, headers, hasBody ? body : undefined)
      } else {
        result = await functionsApi.invokeAdmin(host, fn.name, body)
      }
      const entry: HistoryEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        at: new Date().toISOString(),
        hostId: host.id,
        hostName: host.name,
        functionName: fn.name,
        method: isHttp ? method : 'ADMIN',
        path: isHttp ? path : `/admin/functions/${fn.name}`,
        result,
      }
      onRecord(entry)
      setShown(entry)
      if (result.statusCode === 0) toast.error(`${fn.name} did not answer`, { description: result.error })
      else if (!isHttp && result.statusCode === 202) toast.success(`${fn.name} triggered`, { description: 'The host accepted the invocation (202). Check its logs for the outcome.' })
      else if (result.statusCode >= 400) toast.warning(`${fn.name} → ${result.statusCode}`, { description: `${result.durationMs} ms` })
    } catch (failure) {
      toast.error(`Could not invoke ${fn.name}`, { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setBusy(false)
    }
  }

  const result = shown?.result
  const prettyBody = result ? (result.bodyKind === 'json' ? JSON.stringify(result.body, null, 2) : String(result.body ?? '')) : ''

  return (
    <SidePanel id="functions.RunnerPanel" side="right" defaultWidth={420} className="flex flex-col bg-surface">
      <div className="space-y-2 border-b border-line p-3" onKeyDown={(event) => (event.ctrlKey || event.metaKey) && event.key === 'Enter' && void run()}>
        <div className="flex items-center justify-between">
          <span className="label">Run</span>
          <span className="font-mono text-[10px] text-faint">{isHttp ? 'HTTP request' : 'POST /admin/functions/{name}'}</span>
        </div>
        {isHttp ? (
          <>
            <div className="flex gap-1.5">
              <select className="input w-[92px] font-mono" value={method} onChange={(event) => setMethod(event.target.value)} aria-label="HTTP method">
                {methods.map((item) => <option key={item}>{item}</option>)}
              </select>
              <input className="input flex-1 font-mono" value={path} onChange={(event) => setPath(event.target.value)} placeholder="/api/route?query" spellCheck={false} aria-label="Path" />
            </div>
            <textarea
              className="input h-[52px] resize-none py-1.5 font-mono text-[11px]"
              value={headersText}
              onChange={(event) => setHeadersText(event.target.value)}
              placeholder={'Headers, one per line\nAuthorization: Bearer …'}
              spellCheck={false}
              aria-label="Headers"
            />
            {parsedHeaders.error && <p className="text-[11px] text-[#FCA5A5]">{parsedHeaders.error}</p>}
            {trace && (
              <label className="flex items-center gap-1.5 text-[11px] text-muted">
                <input type="checkbox" checked={sendTrace} onChange={(event) => setSendTrace(event.target.checked)} />
                Send <span className="font-mono">{TRACE_HEADER}: {trace.correlationId}</span>
              </label>
            )}
          </>
        ) : (
          <p className="text-[11px] text-faint">
            {fn.trigger === 'Timer'
              ? 'Runs the timer function now, outside its schedule.'
              : `Runs the function directly with the text below as its trigger input (no ${fn.trigger} message is created).`}
          </p>
        )}
        {hasBody && (
          <textarea
            className="input h-[96px] resize-y py-1.5 font-mono text-[11px]"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder={isHttp ? 'Request body' : 'Input (e.g. the message body as JSON)'}
            spellCheck={false}
            aria-label="Body"
          />
        )}
        {!jsonCheck.ok && <p className="text-[11px] text-warn">Not valid JSON: {jsonCheck.message}. It will be sent as text.</p>}
        <button className="btn btn-primary w-full justify-center" onClick={() => void run()} disabled={blocked || busy} title={running ? 'Ctrl+Enter' : 'The host is not running'}>
          <Play size={12} className={cx(busy && 'animate-pulse')} /> {busy ? 'Running…' : fn.trigger === 'Timer' ? 'Trigger now' : 'Send'}
          <span className="kbd ml-1">Ctrl ↵</span>
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {result ? (
          <>
            <div className="flex items-center gap-2 border-b border-line px-3 py-2">
              <Pill tone={statusTone(result.statusCode)}>{result.statusCode || 'ERR'}</Pill>
              <span className="truncate text-[11px] text-muted">{result.statusText}</span>
              <span className="ml-auto flex shrink-0 gap-2 font-mono text-[10px] text-faint">
                <span>{result.durationMs} ms</span>
                <span>{formatBytes(result.size)}</span>
                <span>{formatTimeMs(shown.at)}</span>
              </span>
            </div>
            <div className="flex items-center gap-1 px-3 pt-2">
              {(['body', 'headers'] as const).map((item) => (
                <button key={item} className={cx('btn btn-ghost h-6 px-2 text-[11px]', tab === item && 'bg-raised text-fg')} onClick={() => setTab(item)}>
                  {item === 'body' ? 'Body' : `Headers (${Object.keys(result.headers).length})`}
                </button>
              ))}
              <button className="icon-btn ml-auto h-6 w-6" onClick={() => void copyText(tab === 'body' ? prettyBody : JSON.stringify(result.headers, null, 2))} aria-label="Copy">
                <Copy size={12} />
              </button>
            </div>
            <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-all px-3 py-2 font-mono text-[11px] text-fg">
              {tab === 'body'
                ? prettyBody || <span className="text-faint">Empty body</span>
                : Object.entries(result.headers).map(([key, value]) => (
                    <div key={key}>
                      <span className="text-[#93C5FD]">{key}</span>: {value}
                    </div>
                  ))}
            </pre>
          </>
        ) : (
          <p className="px-3 py-4 text-xs text-faint">No response yet for {fn.name} in this session.</p>
        )}
      </div>

      <HistoryList history={history} shown={shown} onShow={(entry) => setShown(entry)} onClear={onClearHistory} />
    </SidePanel>
  )
}

function HistoryList({ history, shown, onShow, onClear }: { history: HistoryEntry[]; shown: HistoryEntry | null; onShow: (entry: HistoryEntry) => void; onClear: () => void }) {
  return (
    <div className="max-h-[34%] shrink-0 overflow-y-auto border-t border-line">
      <div className="sticky top-0 flex items-center justify-between bg-surface px-3 py-2">
        <span className="flex items-center gap-1.5">
          <History size={12} className="text-faint" />
          <span className="label">Session history</span>
          <Pill>{history.length}</Pill>
        </span>
        {history.length > 0 && (
          <button className="icon-btn h-5 w-5" onClick={onClear} title="Clear history" aria-label="Clear history">
            <Trash2 size={11} />
          </button>
        )}
      </div>
      {history.length === 0 ? (
        <p className="px-3 pb-3 text-[11px] text-faint">Invocations made in this session appear here.</p>
      ) : (
        history.map((entry) => (
          <button
            key={entry.id}
            onClick={() => onShow(entry)}
            className={cx('flex w-full items-center gap-2 px-3 py-1 text-left font-mono text-[10px] hover:bg-raised', shown?.id === entry.id && 'bg-act-soft')}
          >
            <Pill tone={statusTone(entry.result.statusCode)}>{entry.result.statusCode || 'ERR'}</Pill>
            <span className="w-11 shrink-0 text-faint">{entry.method}</span>
            <span className="truncate text-muted" title={`${entry.hostName} · ${entry.path}`}>{entry.functionName}</span>
            <span className="ml-auto shrink-0 text-faint">{entry.result.durationMs} ms</span>
            <span className="shrink-0 text-ghost">{formatTimeMs(entry.at)}</span>
          </button>
        ))
      )}
    </div>
  )
}
