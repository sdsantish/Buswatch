import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardPaste, Eye, EyeOff, KeyRound, Pencil, Plus, Search, Trash2, Undo2, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { ErrorBanner, Pill, cx } from '@buswatch/shared-sdk/ui'
import { localAppsApi, type EffectiveSetting, type LocalApp, type SettingSource } from '../api'

const NAME = /^[A-Za-z_][A-Za-z0-9_.:-]{0,255}$/
const SENSITIVE = /(key|secret|password|pwd|token|connection|credential)/i
const KEY_VAULT = /^@Microsoft\.KeyVault\(/i
const ACTIVE = new Set(['building', 'starting', 'running'])

const SOURCE_LABEL: Record<SettingSource, string> = {
  default: 'Buswatch default',
  identity: 'Managed identity',
  'local.settings': 'local.settings.json',
  override: 'Override',
}
const SOURCE_TONE: Record<SettingSource, 'neutral' | 'act' | 'ok' | 'warn'> = {
  default: 'neutral',
  identity: 'act',
  'local.settings': 'ok',
  override: 'warn',
}

interface Row {
  id: number
  name: string
  value: string
}

let rowId = 0

/** KEY=VALUE lines (comments, "export " and quotes allowed). */
function parseDotenv(text: string): Array<[string, string]> {
  const result: Array<[string, string]> = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, '')
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    result.push([line.slice(0, eq).trim(), value])
  }
  return result
}

/**
 * Environment variables of a local Function App, as App Service "Environment variables":
 * the effective list with its source, and Buswatch overrides that win over local.settings.json.
 */
export function EnvDialog({ app, onClose }: { app: LocalApp; onClose: () => void }) {
  const client = useQueryClient()
  const settings = useQuery({ queryKey: ['functions', 'settings', app.id], queryFn: () => localAppsApi.settings(app.id) })
  const secrets = useQuery({ queryKey: ['functions', 'kv-secrets'], queryFn: localAppsApi.secrets, staleTime: 15_000 })
  const [rows, setRows] = useState<Row[]>(() => Object.entries(app.env).map(([name, value]) => ({ id: ++rowId, name, value })))
  const [filter, setFilter] = useState('')
  const [reveal, setReveal] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const [picking, setPicking] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && !pasting && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, pasting])

  const base = useMemo(() => new Map((settings.data?.base ?? []).map((item) => [item.name, item])), [settings.data])
  const overrides = new Set(rows.map((row) => row.name))
  const inherited = [...base.values()].filter((item) => !overrides.has(item.name))
  const needle = filter.trim().toLowerCase()
  const match = (name: string, value: string) => !needle || name.toLowerCase().includes(needle) || value.toLowerCase().includes(needle)

  const errors = useMemo(() => {
    const list: string[] = []
    const seen = new Set<string>()
    for (const row of rows) {
      if (!NAME.test(row.name)) list.push(`Invalid name "${row.name}": letters, digits, "_", ".", ":" or "-"`)
      else if (seen.has(row.name)) list.push(`${row.name} is defined twice`)
      seen.add(row.name)
    }
    return list
  }, [rows])

  const draft = Object.fromEntries(rows.map((row) => [row.name, row.value]))
  const dirty = JSON.stringify(draft) !== JSON.stringify(app.env)

  const save = async (restart: boolean) => {
    if (errors.length) return
    setBusy(true)
    try {
      await localAppsApi.update(app.id, { env: draft })
      void client.invalidateQueries({ queryKey: ['functions', 'settings', app.id] })
      if (restart) {
        await localAppsApi.restart(app.id)
        toast.success(`${app.name} restarting with the new variables`)
      } else {
        toast.success('Environment variables saved', { description: ACTIVE.has(app.status) ? 'They apply on the next start or restart.' : 'They apply on the next start.' })
      }
      onClose()
    } catch (failure) {
      toast.error((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const add = (name = '', value = '') => setRows((current) => [...current, { id: ++rowId, name, value }])
  const update = (id: number, patch: Partial<Row>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  const shown = (name: string, value: string) => (reveal || !SENSITIVE.test(name) || KEY_VAULT.test(value) ? value : '••••••••')

  // Portal: the trigger can live inside a row whose actions are hidden until hover (opacity-0).
  return createPortal(
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`${app.name} environment variables`} className="flex max-h-[88vh] w-[880px] animate-pop-in flex-col rounded-md border border-line-strong bg-surface shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold">{app.name} · Environment variables</h2>
            <p className="mt-0.5 truncate font-mono text-[10px] text-faint" title={settings.data?.localSettings.path}>
              {settings.data ? (settings.data.localSettings.exists ? settings.data.localSettings.path : 'No local.settings.json in the project') : 'Loading…'}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="space-y-2 border-b border-line px-4 py-2.5">
          <p className="text-[11px] text-muted">
            Overrides win over <span className="font-mono">local.settings.json</span>, which wins over what Buswatch provides. Values like{' '}
            <span className="font-mono text-fg">@Microsoft.KeyVault(SecretName=…)</span> are resolved from Key Vault when the app starts, as in App Service.
          </p>
          {settings.data?.localSettings.error && <ErrorBanner>{settings.data.localSettings.error}</ErrorBanner>}
          {settings.error && <ErrorBanner>{settings.error.message}</ErrorBanner>}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint" />
              <input className="input h-7 pl-7" placeholder="Filter by name or value" value={filter} onChange={(event) => setFilter(event.target.value)} autoFocus />
            </div>
            <button className="btn h-7 px-2" onClick={() => setReveal((value) => !value)} title="Values of keys that look sensitive are hidden">
              {reveal ? <EyeOff size={12} /> : <Eye size={12} />} {reveal ? 'Hide values' : 'Show values'}
            </button>
            <button className="btn h-7 px-2" onClick={() => setPasting((value) => !value)}>
              <ClipboardPaste size={12} /> Paste .env
            </button>
            <button className="btn btn-primary h-7 px-2" onClick={() => add()}>
              <Plus size={12} /> Add
            </button>
          </div>
          {pasting && (
            <div className="space-y-1.5 rounded border border-line bg-base p-2">
              <textarea className="input h-[100px] resize-none py-1.5 font-mono text-[11px]" placeholder={'KEY=value\n# comments are ignored'} value={pasted} onChange={(event) => setPasted(event.target.value)} spellCheck={false} autoFocus />
              <div className="flex justify-end gap-1">
                <button className="btn btn-ghost h-6 px-2" onClick={() => setPasting(false)}>Cancel</button>
                <button
                  className="btn btn-primary h-6 px-2"
                  onClick={() => {
                    const parsed = parseDotenv(pasted)
                    setRows((current) => {
                      const next = [...current]
                      for (const [name, value] of parsed) {
                        const existing = next.find((row) => row.name === name)
                        if (existing) existing.value = value
                        else next.push({ id: ++rowId, name, value })
                      }
                      return next
                    })
                    toast.success(`${parsed.length} override(s) added`)
                    setPasting(false)
                    setPasted('')
                  }}
                >
                  Add as overrides
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
          <table className="w-full table-fixed text-left text-[11px]">
            <thead className="text-faint">
              <tr className="border-b border-line">
                <th className="w-[34%] py-1.5 font-normal">Name</th>
                <th className="py-1.5 font-normal">Value</th>
                <th className="w-[150px] py-1.5 font-normal">Source</th>
                <th className="w-[64px] py-1.5 font-normal" />
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((row) => match(row.name, row.value) || !row.name)
                .map((row) => {
                  const hidden = base.get(row.name)
                  return (
                    <tr key={row.id} className="border-b border-line align-top">
                      <td className="py-1 pr-1.5">
                        <input className="input h-7 font-mono text-[11px]" placeholder="NAME" value={row.name} onChange={(event) => update(row.id, { name: event.target.value })} spellCheck={false} />
                      </td>
                      <td className="relative py-1 pr-1.5">
                        <input
                          className={cx('input h-7 font-mono text-[11px]', KEY_VAULT.test(row.value) && 'text-warn')}
                          placeholder="value"
                          type={reveal || !SENSITIVE.test(row.name) || KEY_VAULT.test(row.value) ? 'text' : 'password'}
                          value={row.value}
                          onChange={(event) => update(row.id, { value: event.target.value })}
                          spellCheck={false}
                        />
                        {picking === row.id && (
                          <div className="absolute left-0 right-1.5 top-9 z-10 max-h-[180px] overflow-y-auto rounded border border-line-strong bg-overlay p-1 shadow-xl">
                            {(secrets.data ?? []).length === 0 && <p className="px-2 py-1.5 text-faint">No secrets in Key Vault. Create them in the Key Vault module.</p>}
                            {(secrets.data ?? []).map((secret) => (
                              <button
                                key={secret}
                                className="block w-full truncate rounded px-2 py-1 text-left font-mono hover:bg-raised"
                                onClick={() => {
                                  update(row.id, { value: `@Microsoft.KeyVault(SecretName=${secret})` })
                                  setPicking(null)
                                }}
                              >
                                {secret}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5">
                        <Pill tone="warn">Override</Pill>
                        {hidden && (
                          <span className="ml-1 text-[10px] text-faint" title={`Hides ${SOURCE_LABEL[hidden.source]}: ${shown(hidden.name, hidden.value)}`}>
                            over {hidden.source === 'local.settings' ? 'local.settings' : SOURCE_LABEL[hidden.source].toLowerCase()}
                          </span>
                        )}
                      </td>
                      <td className="py-1 text-right">
                        <button className="icon-btn h-7 w-7" onClick={() => setPicking((value) => (value === row.id ? null : row.id))} title="Use a Key Vault secret (@Microsoft.KeyVault reference)" aria-label={`Key Vault secret for ${row.name}`}>
                          <KeyRound size={11} />
                        </button>
                        <button className="icon-btn h-7 w-7" onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))} title={hidden ? `Remove the override (falls back to ${SOURCE_LABEL[hidden.source]})` : 'Remove'} aria-label={`Remove ${row.name}`}>
                          {hidden ? <Undo2 size={11} /> : <Trash2 size={11} />}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              {inherited
                .filter((item) => match(item.name, item.value))
                .map((item: EffectiveSetting) => (
                  <tr key={item.name} className="group border-b border-line">
                    <td className="truncate py-1.5 pr-1.5 font-mono text-fg" title={item.name}>{item.name}</td>
                    <td className={cx('truncate py-1.5 pr-1.5 font-mono', item.keyVault ? 'text-warn' : 'text-muted')} title={item.keyVault ? `Resolved from Key Vault secret ${item.keyVault.secret} at start` : shown(item.name, item.value)}>
                      {shown(item.name, item.value)}
                    </td>
                    <td className="py-1.5">
                      <Pill tone={SOURCE_TONE[item.source]}>{SOURCE_LABEL[item.source]}</Pill>
                    </td>
                    <td className="py-1 text-right">
                      <button className="icon-btn h-7 w-7 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => add(item.name, item.value)} title="Override this value in Buswatch (local.settings.json is not modified)" aria-label={`Override ${item.name}`}>
                        <Pencil size={11} />
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {settings.isPending && <p className="py-3 text-[11px] text-faint">Loading the effective variables…</p>}
        </div>

        <div className="flex items-center gap-2 border-t border-line px-4 py-3">
          {errors.length > 0 ? <p className="min-w-0 flex-1 truncate text-[11px] text-[#FCA5A5]">{errors[0]}</p> : <p className="min-w-0 flex-1 text-[11px] text-faint">{rows.length} override(s) · {inherited.length} inherited</p>}
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={busy || !dirty || errors.length > 0} onClick={() => void save(false)}>Save</button>
          {ACTIVE.has(app.status) && (
            <button className="btn btn-primary" disabled={busy || !dirty || errors.length > 0} onClick={() => void save(true)}>
              Save &amp; restart
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
