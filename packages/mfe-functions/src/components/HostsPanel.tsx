import { useState, type FormEvent, type ReactNode } from 'react'
import { Container, Plus, RefreshCw, Server, Settings2, Trash2, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, Pill, StatusDot, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { functionsApi, hostLabel, type FunctionHost, type HostStatus } from '../api'

function statusDot(status?: HostStatus): 'up' | 'down' | 'pending' {
  if (!status) return 'pending'
  return status.status === 'Running' ? 'up' : 'down'
}

export function HostsPanel({
  hosts,
  statuses,
  selectedId,
  fetching,
  onSelect,
  onAdd,
  onRemove,
  onRefresh,
  onOpenSettings,
  top,
}: {
  hosts: FunctionHost[]
  statuses: Record<string, HostStatus | undefined>
  selectedId: string | null
  fetching: boolean
  onSelect: (id: string) => void
  onAdd: (host: FunctionHost) => void
  onRemove: (id: string) => void
  onRefresh: () => void
  onOpenSettings: () => void
  /** Sección que va antes de los hosts manuales (Function Apps locales). */
  top?: ReactNode
}) {
  const [adding, setAdding] = useState(false)
  const [toRemove, setToRemove] = useState<FunctionHost | null>(null)

  return (
    <SidePanel id="functions.HostsPanel" side="left" defaultWidth={260} className="flex flex-col border-r border-line bg-surface">
      <div className="flex items-center justify-between p-3">
        <span className="flex items-center gap-2">
          <span className="label">Hosts</span>
          <Pill>{hosts.length}</Pill>
        </span>
        <span className="flex">
          <button className="icon-btn h-6 w-6" onClick={onRefresh} title="Check every host now" aria-label="Refresh hosts">
            <RefreshCw size={13} className={cx(fetching && 'animate-spin')} />
          </button>
          <button className="icon-btn h-6 w-6" onClick={() => setAdding((value) => !value)} title="Register a Function host" aria-label="Add host">
            {adding ? <X size={13} /> : <Plus size={13} />}
          </button>
          <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Functions settings (applied without restart)" aria-label="Functions settings">
            <Settings2 size={13} />
          </button>
        </span>
      </div>

      {adding && (
        <AddHostForm
          existing={hosts}
          onCancel={() => setAdding(false)}
          onSubmit={(host) => {
            onAdd(host)
            setAdding(false)
          }}
        />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto pb-3">
        {top}
        <div className="px-1 pb-1 pt-2"><span className="label px-2">Remote hosts</span></div>
        <div className="px-2">
        {hosts.length === 0 ? (
          <p className="px-2 py-3 text-xs text-faint">No hosts. Add the address of a running Function App (func start listens on :7071).</p>
        ) : (
          hosts.map((host) => {
            const status = statuses[host.id]
            const active = host.id === selectedId
            return (
              <div
                key={host.id}
                className={cx('group relative mb-0.5 rounded transition-colors duration-100', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}
              >
                {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
                <button onClick={() => onSelect(host.id)} className="flex w-full min-w-0 flex-col gap-0.5 px-2 py-1.5 text-left">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <StatusDot status={statusDot(status)} />
                    <span className="truncate text-xs font-medium">{host.name}</span>
                    {host.containerName && <Container size={11} className="shrink-0 text-ghost" aria-label="Runs in a container" />}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 pl-3 font-mono text-[10px] text-faint">
                    <span className="truncate">{hostLabel(host)}</span>
                    {status?.status === 'Running' && (
                      <span className="shrink-0" title={`Runtime ${status.version ?? "?"}`}>
                        · {status.latencyMs} ms
                      </span>
                    )}
                    {status && status.status !== 'Running' && <span className="shrink-0 text-[#FCA5A5]">· {status.status.toLowerCase()}</span>}
                  </span>
                </button>
                <button
                  className="icon-btn absolute right-1 top-1.5 h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100"
                  onClick={() => setToRemove(host)}
                  title={`Remove ${host.name}`}
                  aria-label={`Remove ${host.name}`}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            )
          })
        )}
        </div>
      </div>

      <ConfirmDialog
        open={toRemove !== null}
        title="Remove host"
        confirmLabel="Remove"
        onCancel={() => setToRemove(null)}
        onConfirm={() => {
          if (toRemove) {
            onRemove(toRemove.id)
            toast.info(`Removed ${toRemove.name}`, { description: 'The Function App itself is untouched.' })
          }
          setToRemove(null)
        }}
      >
        Remove <span className="font-mono text-fg">{toRemove?.name}</span> ({toRemove && hostLabel(toRemove)}) from this workspace?
      </ConfirmDialog>
    </SidePanel>
  )
}

function AddHostForm({ existing, onSubmit, onCancel }: { existing: FunctionHost[]; onSubmit: (host: FunctionHost) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [address, setAddress] = useState('localhost')
  const [port, setPort] = useState('7071')
  const [masterKey, setMasterKey] = useState('')
  const [containerName, setContainerName] = useState('')
  const [checking, setChecking] = useState(false)

  const portNumber = Number(port)
  const duplicate = existing.some((host) => host.host === address.trim() && host.port === portNumber)
  const error = !/^[A-Za-z0-9.-]+$/.test(address.trim())
    ? 'Host must be a hostname or IP'
    : !Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535
      ? 'Port must be 1–65535'
      : duplicate
        ? 'That host is already registered'
        : containerName && !/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/.test(containerName)
          ? 'Invalid container name'
          : null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (error) return
    const host: FunctionHost = {
      id: `${address.trim()}-${portNumber}-${Date.now().toString(36)}`,
      name: name.trim() || `${address.trim()}:${portNumber}`,
      host: address.trim(),
      port: portNumber,
      ...(masterKey ? { masterKey } : {}),
      ...(containerName ? { containerName } : {}),
    }
    // Se registra aunque esté apagado, pero se avisa con el resultado real del sondeo.
    setChecking(true)
    try {
      const status = await functionsApi.status(host)
      if (status.status === 'Running') toast.success(`${host.name} is running`, { description: `Runtime ${status.version ?? '?'} · ${status.latencyMs} ms` })
      else toast.warning(`${host.name} added, but it is ${status.status.toLowerCase()}`, { description: status.hint ?? status.error })
    } catch (failure) {
      toast.warning(`${host.name} added without a status check`, { description: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      setChecking(false)
    }
    onSubmit(host)
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="mx-3 mb-3 space-y-2 rounded border border-line bg-base p-2.5" onKeyDown={(event) => event.key === 'Escape' && onCancel()}>
      <div className="flex items-center gap-1.5 text-xs font-medium text-fg">
        <Server size={12} /> New host
      </div>
      <input className="input" placeholder="Name (optional)" value={name} onChange={(event) => setName(event.target.value)} autoFocus />
      <div className="flex gap-1.5">
        <input className="input flex-1 font-mono" placeholder="localhost" value={address} onChange={(event) => setAddress(event.target.value)} spellCheck={false} />
        <input className="input w-[72px] font-mono" placeholder="7071" value={port} onChange={(event) => setPort(event.target.value)} inputMode="numeric" />
      </div>
      <input className="input font-mono" type="password" placeholder="Master key (if required)" value={masterKey} onChange={(event) => setMasterKey(event.target.value)} autoComplete="off" />
      <input
        className="input font-mono"
        placeholder="Docker container (optional)"
        value={containerName}
        onChange={(event) => setContainerName(event.target.value)}
        spellCheck={false}
        title="Lets Buswatch start the container when the host is offline"
      />
      {error && address && <p className="text-[11px] text-[#FCA5A5]">{error}</p>}
      <div className="flex justify-end gap-1.5">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn-primary" disabled={Boolean(error) || checking}>
          {checking ? 'Checking…' : 'Add host'}
        </button>
      </div>
    </form>
  )
}
