import { useState, type ReactNode } from 'react'
import { Copy, Fingerprint, Plus, Trash2, X } from 'lucide-react'
import { copyText } from '@buswatch/shared-sdk'
import { Pill } from '@buswatch/shared-sdk/ui'
import type { GatewayView, ManagedIdentity, RoleAssignment } from '../api'

const RESOURCE = /^(\*|\$root|\$logs|\$web|[A-Za-z0-9][A-Za-z0-9-]{0,126})$/

/** Role assignments of one principal (managed identity or app registration), with an inline form to add one. */
export function RoleAssignments({
  view,
  principalClientId,
  busy,
  onAdd,
  onRemove,
}: {
  view: GatewayView
  principalClientId: string
  busy: boolean
  onAdd: (input: { principalClientId: string; role: string; resource: string }) => Promise<boolean>
  onRemove: (assignment: RoleAssignment) => void
}) {
  const roles = Object.keys(view.roleDefinitions ?? {})
  const [adding, setAdding] = useState(false)
  const [role, setRole] = useState(roles[1] ?? roles[0] ?? '')
  const [resource, setResource] = useState('')
  const mine = view.assignments.filter((item) => item.principalClientId === principalClientId)
  const definition = view.roleDefinitions?.[role]
  const target = resource.trim() || '*'
  const error = RESOURCE.test(target) ? null : 'Use * or a container, queue or secret name (letters, digits, "-")'

  return (
    <div className="mt-1 space-y-0.5">
      {mine.map((item) => (
        <div key={item.id} className="group/role flex items-center gap-1 text-[10px]">
          <Pill tone={view.roleDefinitions?.[item.role]?.service === 'queue' ? 'warn' : view.roleDefinitions?.[item.role]?.service === 'keyvault' ? 'ok' : 'act'} title={view.roleDefinitions?.[item.role]?.description}>
            {item.role.replace(/^(Storage|Key Vault) /, '')}
          </Pill>
          <span className="min-w-0 flex-1 truncate font-mono text-faint" title={item.resource === '*' ? 'Whole storage account' : item.resource}>
            {item.resource === '*' ? 'account' : item.resource}
          </span>
          <button className="icon-btn h-4 w-4 opacity-0 focus:opacity-100 group-hover/role:opacity-100" onClick={() => onRemove(item)} title="Remove role assignment" aria-label={`Remove ${item.role} on ${item.resource}`}>
            <X size={10} />
          </button>
        </div>
      ))}
      {adding ? (
        <form
          className="space-y-1.5 rounded border border-line bg-base p-2"
          onSubmit={async (event) => {
            event.preventDefault()
            if (error) return
            if (await onAdd({ principalClientId, role, resource: target })) {
              setAdding(false)
              setResource('')
            }
          }}
          onKeyDown={(event) => event.key === 'Escape' && setAdding(false)}
        >
          <select className="input h-7 text-[11px]" value={role} onChange={(event) => setRole(event.target.value)} aria-label="Role">
            {roles.map((name) => (
              <option key={name} value={name}>{name}</option>
            ))}
          </select>
          <input
            className="input h-7 font-mono text-[11px]"
            placeholder={definition?.service === 'queue' ? 'Queue name, or * for every queue' : definition?.service === 'keyvault' ? 'Secret name, or * for every secret' : 'Container name, or * for every container'}
            value={resource}
            onChange={(event) => setResource(definition?.service === 'keyvault' ? event.target.value : event.target.value.toLowerCase())}
            spellCheck={false}
            autoFocus
          />
          {definition && <p className="text-[10px] text-faint">{definition.description}</p>}
          {error && <p className="text-[10px] text-[#FCA5A5]">{error}</p>}
          <div className="flex justify-end gap-1">
            <button type="button" className="btn btn-ghost h-6 px-2" onClick={() => setAdding(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary h-6 px-2" disabled={busy || Boolean(error) || !role}>Assign</button>
          </div>
        </form>
      ) : (
        <button className="flex items-center gap-1 text-[10px] text-faint hover:text-fg" onClick={() => setAdding(true)}>
          <Plus size={10} /> Role
        </button>
      )}
    </div>
  )
}

/** Environment an app outside Buswatch needs to use this identity with ManagedIdentityCredential. */
function identityEnv(view: GatewayView, identity: ManagedIdentity): string {
  return [`IDENTITY_ENDPOINT=${view.endpoints.msi}`, `IDENTITY_HEADER=${view.identityHeader}`, `AZURE_CLIENT_ID=${identity.clientId}`].join('\n')
}

export function IdentityRow({ view, identity, onDelete, children }: { view: GatewayView; identity: ManagedIdentity; onDelete: () => void; children: ReactNode }) {
  return (
    <div className="group mb-1 rounded px-2 py-1.5 hover:bg-raised">
      <div className="flex items-center gap-1.5">
        <Fingerprint size={11} className="shrink-0 text-faint" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">{identity.name}</span>
        <button
          className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100"
          onClick={() => void copyText(identityEnv(view, identity), 'Environment copied')}
          title="Copy IDENTITY_ENDPOINT, IDENTITY_HEADER and AZURE_CLIENT_ID for an app started outside Buswatch"
          aria-label={`Copy environment for ${identity.name}`}
        >
          <Copy size={11} />
        </button>
        <button className="icon-btn h-5 w-5 opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={onDelete} title="Delete identity" aria-label={`Delete ${identity.name}`}>
          <Trash2 size={11} />
        </button>
      </div>
      <div className="mt-1 flex gap-1">
        <button
          className="flex min-w-0 items-center gap-1 rounded border border-line px-1 font-mono text-[10px] text-faint hover:border-[rgba(255,255,255,0.16)] hover:text-fg"
          onClick={() => void copyText(identity.clientId, 'client_id copied')}
          title={`client_id ${identity.clientId}`}
        >
          <Copy size={9} className="shrink-0" />
          <span className="truncate">client_id {identity.clientId.slice(0, 8)}…</span>
        </button>
        <button
          className="flex min-w-0 items-center gap-1 rounded border border-line px-1 font-mono text-[10px] text-faint hover:border-[rgba(255,255,255,0.16)] hover:text-fg"
          onClick={() => void copyText(identity.principalId, 'principal_id copied')}
          title={`principal_id (oid) ${identity.principalId}`}
        >
          <Copy size={9} className="shrink-0" />
          <span className="truncate">principal {identity.principalId.slice(0, 8)}…</span>
        </button>
      </div>
      {children}
    </div>
  )
}
