import { useEffect, useState, type ReactNode } from 'react'
import { BadgeCheck, Copy, KeyRound, ShieldAlert, ShieldQuestion, Sparkles } from 'lucide-react'
import { copyText, formatBytes, formatDateTime, toast, useNow, validateJson } from '@buswatch/shared-sdk'
import { Pill, cx } from '@buswatch/shared-sdk/ui'
import { POLICY_LABEL, gatewayApi, type AppRegistration, type TokenInspection, type TrafficEntry } from '../api'

/** Resaltado mínimo de JSON: claves, strings, números y literales. */
function JsonView({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2) ?? ''
  const parts = text.split(/("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|\btrue\b|\bfalse\b|\bnull\b)/gi)
  return (
    <pre className="overflow-auto whitespace-pre-wrap break-all rounded border border-line bg-base p-2 font-mono text-[11px] leading-4">
      {parts.map((part, index) => {
        if (index % 2 === 0) return <span key={index} className="text-faint">{part}</span>
        const isKey = part.startsWith('"') && /^\s*:/.test(parts[index + 1] ?? '')
        const className = isKey ? 'text-[#93C5FD]' : part.startsWith('"') ? 'text-ok' : /^(true|false|null)$/i.test(part) ? 'text-warn' : 'text-[#FCD34D]'
        return <span key={index} className={className}>{part}</span>
      })}
    </pre>
  )
}

function Block({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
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

function Headers({ values }: { values?: Record<string, string> }) {
  const entries = Object.entries(values ?? {})
  if (!entries.length) return <p className="text-[11px] text-faint">None.</p>
  return (
    <div className="space-y-0.5 font-mono text-[11px]">
      {entries.map(([key, value]) => (
        <div key={key} className="flex min-w-0 gap-2">
          <span className="shrink-0 text-[#93C5FD]">{key}:</span>
          <span className="min-w-0 break-all text-fg">{key === 'authorization' && value.length > 60 ? `${value.slice(0, 48)}…` : value}</span>
        </div>
      ))}
    </div>
  )
}

function Countdown({ expiresAt }: { expiresAt: string }) {
  const now = useNow(1000)
  const left = Date.parse(expiresAt) - now
  if (left <= 0) return <Pill tone="danger">expired {formatDateTime(expiresAt)}</Pill>
  const minutes = Math.floor(left / 60_000)
  const seconds = Math.floor((left % 60_000) / 1000)
  return <Pill tone={left < 120_000 ? 'warn' : 'ok'}>expires in {minutes}m {String(seconds).padStart(2, '0')}s</Pill>
}

export function TokenWorkbench({ apps, token, onToken }: { apps: AppRegistration[]; token: string; onToken: (token: string) => void }) {
  const [appId, setAppId] = useState('')
  const [audience, setAudience] = useState('')
  const [claims, setClaims] = useState('')
  const [busy, setBusy] = useState(false)
  const [inspection, setInspection] = useState<TokenInspection | null>(null)
  const [inspectError, setInspectError] = useState<string | null>(null)
  const app = apps.find((item) => item.id === appId) ?? apps[0]
  const claimsCheck = claims.trim() ? validateJson(claims) : ({ ok: true } as const)

  // Cada cambio del token se inspecciona en el backend (firma con la clave local).
  useEffect(() => {
    const value = token.trim()
    if (!value) {
      setInspection(null)
      setInspectError(null)
      return
    }
    const timer = window.setTimeout(() => {
      gatewayApi
        .inspect(value)
        .then((result) => {
          setInspection(result)
          setInspectError(null)
        })
        .catch((failure: unknown) => setInspectError(failure instanceof Error ? failure.message : String(failure)))
    }, 250)
    return () => window.clearTimeout(timer)
  }, [token])

  const generate = async () => {
    if (!app || !claimsCheck.ok) return
    let customClaims: Record<string, unknown> | undefined
    if (claims.trim()) {
      const parsed = JSON.parse(claims) as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return toast.error('Custom claims must be a JSON object')
      customClaims = parsed as Record<string, unknown>
    }
    setBusy(true)
    try {
      const issued = await gatewayApi.generate({ appId: app.id, audience: audience.trim() || undefined, customClaims })
      onToken(issued.token)
      toast.success(`Token issued for ${app.name}`, { description: `aud ${issued.audience} · expires ${formatDateTime(issued.expiresAt)}` })
    } catch (failure) {
      toast.error('Could not issue the token', { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setBusy(false)
    }
  }

  const signature = inspection?.signature
  return (
    <>
      <Block title="Get token">
        {apps.length === 0 ? (
          <p className="text-[11px] text-faint">Register an app on the left first.</p>
        ) : (
          <div className="space-y-2">
            <select className="input" value={app?.id ?? ''} onChange={(event) => setAppId(event.target.value)} aria-label="App registration">
              {apps.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <input className="input font-mono" placeholder={app ? `Audience (default api://${app.clientId.slice(0, 8)}…)` : 'Audience'} value={audience} onChange={(event) => setAudience(event.target.value)} spellCheck={false} />
            <textarea className="input h-[64px] resize-y py-1.5 font-mono text-[11px]" placeholder={'Custom claims (JSON object)\n{ "tenant": "contoso" }'} value={claims} onChange={(event) => setClaims(event.target.value)} spellCheck={false} />
            {!claimsCheck.ok && <p className="text-[11px] text-[#FCA5A5]">{claimsCheck.message}</p>}
            <button className="btn btn-primary w-full justify-center" onClick={() => void generate()} disabled={busy || !claimsCheck.ok}>
              <Sparkles size={12} /> {busy ? 'Signing…' : 'Generate JWT'}
            </button>
          </div>
        )}
      </Block>

      <Block
        title="JWT inspector"
        action={
          token.trim() && (
            <span className="flex gap-1">
              <button className="btn btn-ghost h-6 px-1.5 text-[11px]" onClick={() => void copyText(token.trim(), 'Token copied')}>
                <Copy size={11} /> Token
              </button>
              <button className="btn btn-ghost h-6 px-1.5 text-[11px]" onClick={() => void copyText(`Authorization: Bearer ${token.trim()}`, 'Header copied')}>
                <Copy size={11} /> Header
              </button>
            </span>
          )
        }
      >
        <textarea
          className="input h-[84px] resize-y break-all py-1.5 font-mono text-[10px]"
          placeholder="Paste any JWT (Bearer prefix allowed)"
          value={token}
          onChange={(event) => onToken(event.target.value)}
          spellCheck={false}
          aria-label="JWT"
        />
        {inspectError && <p className="mt-1 text-[11px] text-[#FCA5A5]">{inspectError}</p>}
        {inspection && (
          <div className="mt-2 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cx(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
                  signature === 'valid' ? 'border-ok-line bg-ok-soft text-ok' : signature === 'foreign' ? 'border-warn-line bg-warn-soft text-warn' : 'border-danger-line bg-danger-soft text-[#FCA5A5]',
                )}
                title={inspection.error}
              >
                {signature === 'valid' ? <BadgeCheck size={12} /> : signature === 'foreign' ? <ShieldQuestion size={12} /> : <ShieldAlert size={12} />}
                {signature === 'valid' ? 'Signature verified (local key)' : signature === 'foreign' ? 'Signed by another issuer' : 'Invalid signature'}
              </span>
              {inspection.expiresAt && <Countdown expiresAt={inspection.expiresAt} />}
              {inspection.issuerMatches === false && signature === 'valid' && <Pill tone="warn" title="iss differs from the current issuer URL (issuerBaseUrl or host changed)">iss mismatch</Pill>}
            </div>
            {inspection.error && signature !== 'valid' && <p className="text-[11px] text-faint">{inspection.error}</p>}
            {inspection.header && (
              <div>
                <p className="mb-1 text-[10px] uppercase tracking-wide text-ghost">Header</p>
                <JsonView value={inspection.header} />
              </div>
            )}
            {inspection.payload && (
              <div>
                <p className="mb-1 text-[10px] uppercase tracking-wide text-ghost">
                  Payload{inspection.issuedAt && <span className="normal-case tracking-normal"> · iat {formatDateTime(inspection.issuedAt)}</span>}
                </p>
                <JsonView value={inspection.payload} />
              </div>
            )}
          </div>
        )}
      </Block>
    </>
  )
}

export function TrafficInspector({ entry }: { entry: TrafficEntry }) {
  const [tab, setTab] = useState<'client' | 'backend' | 'response'>('client')
  return (
    <>
      <div className="space-y-1 border-b border-line px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted">{entry.method}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg" title={entry.path}>{entry.path}</span>
          <Pill tone={entry.status >= 500 || entry.status === 0 ? 'danger' : entry.status >= 400 ? 'warn' : 'ok'}>{entry.status}</Pill>
        </div>
        <p className="font-mono text-[10px] text-faint">
          {formatDateTime(entry.at)} · {entry.durationMs} ms · {entry.apiName ?? 'no API'} {entry.consumer && `· ${entry.consumer}`}
        </p>
        <div className="flex items-center gap-2">
          <Pill tone={entry.policy === 'ok' ? 'ok' : entry.policy === 'backend-error' ? 'warn' : 'danger'}>{POLICY_LABEL[entry.policy]}</Pill>
          <span className="truncate text-[11px] text-muted" title={entry.policyDetail}>{entry.policyDetail}</span>
        </div>
        <button className="flex items-center gap-1 font-mono text-[10px] text-faint hover:text-fg" onClick={() => void copyText(entry.correlationId, 'Correlation id copied')}>
          <KeyRound size={10} /> x-correlation-id {entry.correlationId}
        </button>
      </div>
      <div className="flex gap-1 px-3 pt-2" role="tablist">
        {(
          [
            ['client', 'Client request'],
            ['backend', 'To backend'],
            ['response', 'Response'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={cx('btn btn-ghost h-6 px-2 text-[11px]', tab === id && 'bg-raised text-fg')} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'client' && (
        <>
          <Block title="Headers">
            <Headers values={entry.requestHeaders} />
          </Block>
          <Block title={`Body · ${formatBytes(entry.requestBodySize)}`}>
            {entry.requestBody ? <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-fg">{entry.requestBody}</pre> : <p className="text-[11px] text-faint">Empty.</p>}
          </Block>
        </>
      )}
      {tab === 'backend' &&
        (entry.targetUrl ? (
          <>
            <Block title="Forwarded to">
              <p className="break-all font-mono text-[11px] text-fg">{entry.method} {entry.targetUrl}</p>
            </Block>
            <Block title="Headers after policies">
              <Headers values={entry.forwardedHeaders} />
            </Block>
          </>
        ) : (
          <p className="px-3 py-3 text-[11px] text-faint">Not forwarded: the gateway answered with {POLICY_LABEL[entry.policy]}.</p>
        ))}
      {tab === 'response' && (
        <>
          <Block title="Headers">
            <Headers values={entry.responseHeaders} />
          </Block>
          <Block title={`Body · ${formatBytes(entry.responseBodySize ?? 0)}`}>
            {entry.responseBody ? <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-fg">{entry.responseBody}</pre> : <p className="text-[11px] text-faint">Empty.</p>}
          </Block>
        </>
      )}
    </>
  )
}
