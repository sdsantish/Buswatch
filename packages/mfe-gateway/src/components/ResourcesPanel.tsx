import { useState, type FormEvent, type ReactNode } from 'react'
import { Copy, Fingerprint, KeyRound, Pencil, Plus, Power, RotateCcw, Settings2, Shield, Trash2, Waypoints, X } from 'lucide-react'
import { copyText, toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, Pill, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { gatewayApi, splitList, type ApiInput, type ApiRoute, type GatewayView } from '../api'
import { IdentityRow, RoleAssignments } from './Identities'

type Pending = { kind: 'app' | 'api' | 'key' | 'identity' | 'assignment'; id: string; name: string; action: 'delete' | 'rotate' }

function Header({ icon, title, count, onAdd, addLabel }: { icon: ReactNode; title: string; count: number; onAdd: () => void; addLabel: string }) {
  return (
    <div className="mb-1.5 flex items-center justify-between">
      <span className="flex items-center gap-2">
        {icon}
        <span className="label">{title}</span>
        <Pill>{count}</Pill>
      </span>
      <button className="icon-btn h-6 w-6" onClick={onAdd} title={addLabel} aria-label={addLabel}>
        <Plus size={13} />
      </button>
    </div>
  )
}

function CopyChip({ label, value, secret, url }: { label: string; value: string; secret?: boolean; url?: boolean }) {
  return (
    <button
      className="flex min-w-0 items-center gap-1 rounded border border-line px-1 font-mono text-[10px] text-faint hover:border-[rgba(255,255,255,0.16)] hover:text-fg"
      onClick={() => void copyText(value, `${label} copied`)}
      title={url ? `Copy ${value}` : `Copy ${label}`}
    >
      <Copy size={9} className="shrink-0" />
      <span className="truncate">{url ? label : secret ? `${label} ••••` : `${label} ${value.slice(0, 8)}…`}</span>
    </button>
  )
}

export function ResourcesPanel({ view, onChange, onOpenSettings }: { view?: GatewayView; onChange: (next: GatewayView) => void; onOpenSettings: () => void }) {
  const [form, setForm] = useState<'app' | 'key' | 'identity' | { api: ApiRoute | null } | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)

  const run = async (task: () => Promise<GatewayView>, success: string) => {
    setBusy(true)
    try {
      onChange(await task())
      toast.success(success)
      return true
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : String(failure))
      return false
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => {
    if (!pending) return
    const { kind, id, name, action } = pending
    const ok =
      action === 'rotate'
        ? await run(() => gatewayApi.rotateSecret(id), `New client secret for ${name}`)
        : await run(
            () =>
              kind === 'app'
                ? gatewayApi.deleteApp(id)
                : kind === 'api'
                  ? gatewayApi.deleteApi(id)
                  : kind === 'identity'
                    ? gatewayApi.deleteIdentity(id)
                    : kind === 'assignment'
                      ? gatewayApi.deleteAssignment(id)
                      : gatewayApi.deleteKey(id),
            kind === 'assignment' ? `${name} removed` : `${name} deleted`,
          )
    if (ok) setPending(null)
  }

  const assignments = (principalClientId: string) =>
    view && (
      <RoleAssignments
        view={view}
        principalClientId={principalClientId}
        busy={busy}
        onAdd={(input) => run(() => gatewayApi.createAssignment(input), `${input.role} assigned on ${input.resource === '*' ? 'the account' : input.resource}`)}
        onRemove={(item) => setPending({ kind: 'assignment', id: item.id, name: `${item.role} on ${item.resource === '*' ? 'the account' : item.resource}`, action: 'delete' })}
      />
    )

  return (
    <SidePanel id="gateway.ResourcesPanel" side="left" defaultWidth={300} className="flex flex-col overflow-y-auto border-r border-line bg-surface">
      <section className="space-y-1.5 border-b border-line p-3">
        <div className="flex items-center justify-between">
          <span className="label">Local tenant</span>
          <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Gateway settings (applied without restart)" aria-label="Gateway settings">
            <Settings2 size={13} />
          </button>
        </div>
        {view ? (
          <>
            <p className="truncate font-mono text-[11px] text-fg" title={view.endpoints.issuer}>{view.endpoints.tenantId}</p>
            <div className="flex flex-wrap gap-1">
              <CopyChip url label="issuer" value={view.endpoints.issuer} />
              <CopyChip url label="token" value={view.endpoints.token} />
              <CopyChip url label="discovery" value={view.endpoints.discovery} />
              <CopyChip url label="jwks" value={view.endpoints.jwks} />
              <CopyChip url label="apim" value={view.endpoints.apim} />
              <CopyChip url label="msi" value={view.endpoints.msi} />
            </div>
            <p className="font-mono text-[10px] text-faint" title={view.kid}>RS256 · kid {view.kid.slice(0, 12)}…</p>
          </>
        ) : (
          <p className="text-[11px] text-faint">Loading…</p>
        )}
      </section>

      <section className="border-b border-line p-3">
        <Header icon={<Shield size={12} className="text-faint" />} title="App registrations" count={view?.apps.length ?? 0} onAdd={() => setForm('app')} addLabel="Register app" />
        {form === 'app' && <AppForm busy={busy} onCancel={() => setForm(null)} onSubmit={async (input) => (await run(() => gatewayApi.createApp(input), `${input.name} registered`)) && setForm(null)} />}
        {view?.apps.length === 0 && form !== 'app' && <p className="text-[11px] text-faint">No apps. Register one to get a client_id and secret.</p>}
        {view?.apps.map((app) => (
          <div key={app.id} className="group mb-1 rounded px-2 py-1.5 hover:bg-raised">
            <div className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">{app.name}</span>
              <span className="font-mono text-[10px] text-faint">{app.ttlMinutes}m</span>
              <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => setPending({ kind: 'app', id: app.id, name: app.name, action: 'rotate' })} title="Rotate client secret" aria-label={`Rotate secret of ${app.name}`}>
                <RotateCcw size={11} />
              </button>
              <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => setPending({ kind: 'app', id: app.id, name: app.name, action: 'delete' })} title="Delete app" aria-label={`Delete ${app.name}`}>
                <Trash2 size={11} />
              </button>
            </div>
            <div className="mt-1 flex gap-1">
              <CopyChip label="client_id" value={app.clientId} />
              <CopyChip label="secret" value={app.clientSecret} secret />
            </div>
            {(app.roles.length > 0 || app.scopes.length > 0) && (
              <div className="mt-1 flex flex-wrap gap-1">
                {app.roles.map((role) => <Pill key={`r-${role}`} tone="act" title="App role (roles claim)">{role}</Pill>)}
                {app.scopes.map((scope) => <Pill key={`s-${scope}`} title="Delegated scope (scp claim)">{scope}</Pill>)}
              </div>
            )}
            {assignments(app.clientId)}
          </div>
        ))}
      </section>

      <section className="border-b border-line p-3">
        <Header icon={<Fingerprint size={12} className="text-faint" />} title="Managed identities" count={view?.identities.length ?? 0} onAdd={() => setForm('identity')} addLabel="New user-assigned identity" />
        {form === 'identity' && <IdentityForm busy={busy} onCancel={() => setForm(null)} onSubmit={async (name, clientId) => (await run(() => gatewayApi.createIdentity(name, clientId), `${name} created`)) && setForm(null)} />}
        {view?.identities.length === 0 && form !== 'identity' && (
          <p className="text-[11px] text-faint">No identities. Create one, give it Storage roles and use its client_id with ManagedIdentityCredential, as in Azure.</p>
        )}
        {view?.identities.map((identity) => (
          <IdentityRow key={identity.id} view={view} identity={identity} onDelete={() => setPending({ kind: 'identity', id: identity.id, name: identity.name, action: 'delete' })}>
            {assignments(identity.clientId)}
          </IdentityRow>
        ))}
      </section>

      <section className="border-b border-line p-3">
        <Header icon={<Waypoints size={12} className="text-faint" />} title="APIM APIs" count={view?.apis.length ?? 0} onAdd={() => setForm({ api: null })} addLabel="Add API route" />
        {typeof form === 'object' && form !== null && (
          <ApiForm
            key={form.api?.id ?? 'new'}
            initial={form.api}
            busy={busy}
            onCancel={() => setForm(null)}
            onSubmit={async (input) =>
              (await run(() => (form.api ? gatewayApi.updateApi(form.api.id, input) : gatewayApi.createApi(input)), form.api ? `${input.name} updated` : `/apim/${input.prefix} published`)) && setForm(null)
            }
          />
        )}
        {view?.apis.length === 0 && !(typeof form === 'object' && form) && <p className="text-[11px] text-faint">No APIs. Publish a prefix that forwards to a local service.</p>}
        {view?.apis.map((api) => (
          <div key={api.id} className="group mb-1 rounded px-2 py-1.5 hover:bg-raised">
            <div className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">{api.name}</span>
              <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => setForm({ api })} title="Edit" aria-label={`Edit ${api.name}`}>
                <Pencil size={11} />
              </button>
              <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => setPending({ kind: 'api', id: api.id, name: api.name, action: 'delete' })} title="Delete" aria-label={`Delete ${api.name}`}>
                <Trash2 size={11} />
              </button>
            </div>
            <button className="mt-0.5 block w-full truncate text-left font-mono text-[10px] text-muted hover:text-fg" onClick={() => void copyText(`${view.endpoints.apim}/${api.prefix}`, 'Gateway URL copied')} title={`${view.endpoints.apim}/${api.prefix} → ${api.targetUrl}`}>
              /apim/{api.prefix}/* → {api.targetUrl}
            </button>
            {view.apimHttps?.listening && (
              <button className="block w-full truncate text-left font-mono text-[10px] text-faint hover:text-fg" onClick={() => void copyText(`${view.apimHttps.url}${api.prefix}`, 'HTTPS gateway URL copied')} title="Same API over HTTPS (Buswatch local CA)">
                {view.apimHttps.url}{api.prefix}
              </button>
            )}
            <div className="mt-1 flex flex-wrap gap-1">
              {api.requireSubscription && <Pill tone="warn">sub key{api.subscriptionKeyHeader ? ` · ${api.subscriptionKeyHeader}` : ''}</Pill>}
              {api.requireJwt && <Pill tone="act">JWT{api.requiredAudience ? ` · ${api.requiredAudience}` : ''}</Pill>}
              {api.requiredScopes.map((scope) => <Pill key={scope}>{scope}</Pill>)}
              {!api.requireSubscription && !api.requireJwt && <Pill quiet>open</Pill>}
            </div>
          </div>
        ))}
      </section>

      <section className="p-3">
        <Header icon={<KeyRound size={12} className="text-faint" />} title="Subscription keys" count={view?.keys.length ?? 0} onAdd={() => setForm('key')} addLabel="New subscription key" />
        {form === 'key' && <KeyForm busy={busy} onCancel={() => setForm(null)} onSubmit={async (name, key) => (await run(() => gatewayApi.createKey(name, key), `Key for ${name} created`)) && setForm(null)} />}
        {view?.keys.length === 0 && form !== 'key' && <p className="text-[11px] text-faint">No keys. APIs that require a subscription reject every call until you create one.</p>}
        {view?.keys.map((key) => (
          <div key={key.id} className={cx('group mb-1 flex items-center gap-1.5 rounded px-2 py-1.5 hover:bg-raised', !key.active && 'opacity-60')}>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-xs text-fg">{key.name}</span>
                {!key.active && <Pill tone="danger">revoked</Pill>}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5">
                <CopyChip label="key" value={key.key} />
                <span className="font-mono text-[10px] text-faint">{key.useCount ?? 0} calls</span>
              </div>
            </div>
            <button
              className="icon-btn h-5 w-5"
              onClick={() => void run(() => gatewayApi.setKeyActive(key.id, !key.active), key.active ? `${key.name} revoked` : `${key.name} reactivated`)}
              title={key.active ? 'Revoke' : 'Reactivate'}
              aria-label={key.active ? `Revoke ${key.name}` : `Reactivate ${key.name}`}
            >
              <Power size={11} className={key.active ? 'text-ok' : 'text-faint'} />
            </button>
            <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => setPending({ kind: 'key', id: key.id, name: key.name, action: 'delete' })} title="Delete" aria-label={`Delete ${key.name}`}>
              <Trash2 size={11} />
            </button>
          </div>
        ))}
      </section>

      <ConfirmDialog
        open={pending !== null}
        title={pending?.action === 'rotate' ? 'Rotate client secret' : pending?.kind === 'assignment' ? 'Remove role assignment' : 'Delete'}
        confirmLabel={pending?.action === 'rotate' ? 'Rotate' : pending?.kind === 'assignment' ? 'Remove' : 'Delete'}
        busy={busy}
        onCancel={() => setPending(null)}
        onConfirm={() => void confirm()}
      >
        {pending?.action === 'rotate'
          ? `${pending.name} gets a new client_secret; the current one stops working immediately. Tokens already issued stay valid until they expire.`
          : pending?.kind === 'assignment'
            ? `Remove ${pending.name}? Requests that rely on it get 403 within two seconds.`
            : `Delete ${pending?.name}? Callers that depend on it start failing right away.`}
      </ConfirmDialog>
    </SidePanel>
  )
}

function FormShell({ title, children, onSubmit, onCancel, busy, submitLabel, disabled }: { title: string; children: ReactNode; onSubmit: () => void; onCancel: () => void; busy: boolean; submitLabel: string; disabled?: boolean }) {
  return (
    <form
      className="mb-2 space-y-2 rounded border border-line bg-base p-2.5"
      onSubmit={(event: FormEvent) => (event.preventDefault(), onSubmit())}
      onKeyDown={(event) => event.key === 'Escape' && onCancel()}
    >
      <div className="flex items-center justify-between text-xs font-medium text-fg">
        {title}
        <button type="button" className="icon-btn h-5 w-5" onClick={onCancel} aria-label="Cancel">
          <X size={12} />
        </button>
      </div>
      {children}
      <div className="flex justify-end">
        <button type="submit" className="btn btn-primary" disabled={busy || disabled}>{submitLabel}</button>
      </div>
    </form>
  )
}

function AppForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (input: { name: string; ttlMinutes: number; roles: string[]; scopes: string[] }) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [ttl, setTtl] = useState('60')
  const [roles, setRoles] = useState('')
  const [scopes, setScopes] = useState('')
  const ttlNumber = Number(ttl)
  const valid = name.trim() && Number.isInteger(ttlNumber) && ttlNumber >= 1 && ttlNumber <= 1440
  return (
    <FormShell title="Register app" busy={busy} disabled={!valid} submitLabel="Register" onCancel={onCancel} onSubmit={() => onSubmit({ name: name.trim(), ttlMinutes: ttlNumber, roles: splitList(roles), scopes: splitList(scopes) })}>
      <input className="input" placeholder="Display name" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      <label className="flex items-center gap-2 text-[11px] text-muted">
        Token TTL
        <input className="input w-[70px] font-mono" value={ttl} onChange={(event) => setTtl(event.target.value)} inputMode="numeric" /> minutes
      </label>
      <input className="input font-mono" placeholder="App roles: Payments.Write, Admin" value={roles} onChange={(event) => setRoles(event.target.value)} spellCheck={false} />
      <input className="input font-mono" placeholder="Scopes: payments.read" value={scopes} onChange={(event) => setScopes(event.target.value)} spellCheck={false} />
      <p className="text-[10px] text-faint">client_id and client_secret are generated by the server.</p>
    </FormShell>
  )
}

function IdentityForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (name: string, clientId?: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [clientId, setClientId] = useState('')
  const invalid = clientId.trim() && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId.trim())
  return (
    <FormShell title="New user-assigned identity" busy={busy} disabled={!name.trim() || Boolean(invalid)} submitLabel="Create" onCancel={onCancel} onSubmit={() => onSubmit(name.trim(), clientId.trim() || undefined)}>
      <input className="input" placeholder="Name: uami-analytics-landing" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      <input className="input font-mono" placeholder="client_id (optional): the one from Azure" value={clientId} onChange={(event) => setClientId(event.target.value)} spellCheck={false} />
      {invalid && <p className="text-[10px] text-[#FCA5A5]">client_id must be a GUID</p>}
      <p className="text-[10px] text-faint">Reuse the Azure client_id to keep the same settings locally; empty generates one. Apps get tokens from the msi endpoint.</p>
    </FormShell>
  )
}

function KeyForm({ busy, onSubmit, onCancel }: { busy: boolean; onSubmit: (name: string, key?: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [key, setKey] = useState('')
  const keyError = key && !/^[!-~]{8,256}$/.test(key) ? 'Key: 8-256 printable characters, no spaces' : null
  return (
    <FormShell title="New subscription key" busy={busy} disabled={!name.trim() || Boolean(keyError)} submitLabel="Create" onCancel={onCancel} onSubmit={() => onSubmit(name.trim(), key || undefined)}>
      <input className="input" placeholder="Subscription name (consumer)" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      <input className="input font-mono" placeholder="Key value (optional, random if empty)" value={key} onChange={(event) => setKey(event.target.value)} spellCheck={false} />
      {keyError && <p className="text-[11px] text-[#FCA5A5]">{keyError}</p>}
    </FormShell>
  )
}

function ApiForm({ initial, busy, onSubmit, onCancel }: { initial: ApiRoute | null; busy: boolean; onSubmit: (input: ApiInput) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name ?? '')
  const [prefix, setPrefix] = useState(initial?.prefix ?? '')
  const [target, setTarget] = useState(initial?.targetUrl ?? 'http://localhost:8080')
  const [requireSubscription, setRequireSubscription] = useState(initial?.requireSubscription ?? true)
  const [keyHeader, setKeyHeader] = useState(initial?.subscriptionKeyHeader ?? '')
  const [requireJwt, setRequireJwt] = useState(initial?.requireJwt ?? false)
  const [audience, setAudience] = useState(initial?.requiredAudience ?? '')
  const [scopes, setScopes] = useState(initial?.requiredScopes.join(', ') ?? '')
  const [inject, setInject] = useState(Object.entries(initial?.injectHeaders ?? {}).map(([key, value]) => `${key}: ${value}`).join('\n'))
  const [remove, setRemove] = useState(initial?.removeHeaders.join(', ') ?? '')

  const injectHeaders: Record<string, string> = {}
  let injectError: string | null = null
  for (const [index, raw] of inject.split('\n').entries()) {
    const line = raw.trim()
    if (!line) continue
    const colon = line.indexOf(':')
    if (colon <= 0) injectError = `Line ${index + 1}: expected "Header: value"`
    else injectHeaders[line.slice(0, colon).trim()] = line.slice(colon + 1).trim()
  }
  const prefixError = prefix && !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(prefix) ? 'Prefix: lowercase letters, digits, "-" or "_"' : null
  const targetError = target && !/^https?:\/\/[^\s]+$/.test(target) ? 'Target must be an http(s) URL' : null
  const keyHeaderError = keyHeader && !/^[A-Za-z0-9-]{1,64}$/.test(keyHeader) ? 'Key header: letters, digits and "-"' : null
  const error = prefixError ?? targetError ?? keyHeaderError ?? injectError

  return (
    <FormShell
      title={initial ? `Edit ${initial.name}` : 'Add API route'}
      busy={busy}
      disabled={!name.trim() || !prefix || !target || Boolean(error)}
      submitLabel={initial ? 'Save' : 'Publish'}
      onCancel={onCancel}
      onSubmit={() =>
        onSubmit({
          name: name.trim(),
          prefix,
          targetUrl: target.trim(),
          requireSubscription,
          subscriptionKeyHeader: requireSubscription && keyHeader.trim() ? keyHeader.trim() : undefined,
          requireJwt,
          requiredAudience: requireJwt && audience.trim() ? audience.trim() : undefined,
          requiredScopes: requireJwt ? splitList(scopes) : [],
          injectHeaders,
          removeHeaders: splitList(remove),
        })
      }
    >
      <input className="input" placeholder="Name" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      <div className="flex items-center gap-1 font-mono text-[11px] text-faint">
        /apim/
        <input className="input flex-1 font-mono" placeholder="payments" value={prefix} onChange={(event) => setPrefix(event.target.value.toLowerCase())} spellCheck={false} />
        /*
      </div>
      <input className="input font-mono" placeholder="http://localhost:8080" value={target} onChange={(event) => setTarget(event.target.value)} spellCheck={false} />
      <label className="flex items-center gap-2 text-[11px] text-muted">
        <input type="checkbox" checked={requireSubscription} onChange={(event) => setRequireSubscription(event.target.checked)} /> Require subscription key
      </label>
      {requireSubscription && (
        <input className="input font-mono" placeholder="Key header (default Ocp-Apim-Subscription-Key)" value={keyHeader} onChange={(event) => setKeyHeader(event.target.value)} spellCheck={false} />
      )}
      <label className="flex items-center gap-2 text-[11px] text-muted">
        <input type="checkbox" checked={requireJwt} onChange={(event) => setRequireJwt(event.target.checked)} /> Validate JWT (local JWKS)
      </label>
      {requireJwt && (
        <>
          <input className="input font-mono" placeholder="Required aud (optional): api://payments" value={audience} onChange={(event) => setAudience(event.target.value)} spellCheck={false} />
          <input className="input font-mono" placeholder="Required scopes or roles: Payments.Write" value={scopes} onChange={(event) => setScopes(event.target.value)} spellCheck={false} />
        </>
      )}
      <textarea className="input h-[52px] resize-none py-1.5 font-mono text-[11px]" placeholder={'Inject headers\nX-Env: local'} value={inject} onChange={(event) => setInject(event.target.value)} spellCheck={false} />
      <input className="input font-mono" placeholder="Remove headers: x-internal" value={remove} onChange={(event) => setRemove(event.target.value)} spellCheck={false} />
      {error && <p className="text-[11px] text-[#FCA5A5]">{error}</p>}
    </FormShell>
  )
}
