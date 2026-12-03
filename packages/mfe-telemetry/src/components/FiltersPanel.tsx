import { Copy, Radio, Settings2 } from 'lucide-react'
import { copyText, formatRelative, useNow } from '@buswatch/shared-sdk'
import { Pill, StatusDot, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { ANONYMOUS, KINDS, SEVERITIES, type Receiver, type TelemetryKind } from '../api'

function Check({ checked, onChange, children, count, danger }: { checked: boolean; onChange: () => void; children: React.ReactNode; count: number; danger?: boolean }) {
  return (
    <label className={cx('flex h-7 cursor-pointer items-center gap-2 rounded px-2 text-xs hover:bg-raised', checked ? 'text-fg' : 'text-faint')}>
      <input type="checkbox" checked={checked} onChange={onChange} className="accent-[#3B82F6]" />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <Pill tone={danger && count > 0 ? 'danger' : 'neutral'}>{count}</Pill>
    </label>
  )
}

export function FiltersPanel({
  receiver,
  receiverError,
  connected,
  roles,
  hiddenRoles,
  onToggleRole,
  onOnlyRole,
  kindCounts,
  hiddenKinds,
  onToggleKind,
  severityCounts,
  hiddenSeverities,
  onToggleSeverity,
  onOpenSettings,
}: {
  receiver?: Receiver
  receiverError?: string
  connected: boolean
  roles: Array<[string, number]>
  hiddenRoles: string[]
  onToggleRole: (role: string) => void
  onOnlyRole: (role: string) => void
  kindCounts: Record<string, number>
  hiddenKinds: TelemetryKind[]
  onToggleKind: (kind: TelemetryKind) => void
  severityCounts: number[]
  hiddenSeverities: number[]
  onToggleSeverity: (severity: number) => void
  onOpenSettings: () => void
}) {
  const now = useNow(5000)
  const stats = receiver?.stats
  // Los tipos opcionales solo aparecen si llegaron.
  const kinds = KINDS.filter((meta) => ['trace', 'exception', 'dependency', 'request', 'event'].includes(meta.kind) || (kindCounts[meta.kind] ?? 0) > 0)

  return (
    <SidePanel id="telemetry.FiltersPanel" side="left" defaultWidth={264} className="flex flex-col overflow-y-auto border-r border-line bg-surface">
      <section className="space-y-2 border-b border-line p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="label">Receiver</span>
            <span
              className={cx(
                'flex items-center gap-1 rounded-full border px-1.5 text-[10px] leading-4',
                receiver && connected ? 'border-ok-line bg-ok-soft text-ok' : receiverError ? 'border-danger-line bg-danger-soft text-[#FCA5A5]' : 'border-line text-faint',
              )}
              title={receiverError ?? (connected ? 'API reachable and the live socket is connected' : 'Live socket disconnected')}
            >
              <StatusDot status={receiver && connected ? 'up' : receiverError ? 'down' : 'pending'} />
              {receiver && connected ? 'Listening' : receiverError ? 'Offline' : 'Connecting'}
            </span>
          </span>
          <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Telemetry settings (applied without restart)" aria-label="Telemetry settings">
            <Settings2 size={13} />
          </button>
        </div>
        {receiver ? (
          <>
            <div className="flex items-center gap-1.5 rounded border border-line bg-base px-2 py-1.5">
              <Radio size={12} className="shrink-0 text-ok" />
              <span className="truncate font-mono text-[10px] text-muted" title={receiver.trackUrl}>{receiver.ingestionEndpoint}</span>
            </div>
            <button className="btn w-full justify-center" onClick={() => void copyText(receiver.connectionString, 'Connection string copied')} title={receiver.connectionString}>
              <Copy size={12} /> Copy connection string
            </button>
            {receiver.otlpEndpoint && (
              <button
                className="btn w-full justify-center"
                onClick={() => void copyText(`OTEL_EXPORTER_OTLP_ENDPOINT=${receiver.otlpEndpoint}
OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`, 'OTLP settings copied')}
                title={`OpenTelemetry (OTLP/HTTP): ${receiver.otlpEndpoint}/v1/traces and /v1/logs. Container Apps get it automatically.`}
              >
                <Copy size={12} /> Copy OTLP settings
              </button>
            )}
            <p className="font-mono text-[10px] leading-4 text-faint">
              {stats!.accepted} accepted · {stats!.rejected} rejected · {stats!.buffered}/{stats!.bufferSize} buffered
              {stats!.evicted > 0 && ` · ${stats!.evicted} evicted`}
              <br />
              {stats!.lastBatchAt ? `last batch ${formatRelative(stats!.lastBatchAt, now)}` : 'nothing received yet'}
            </p>
          </>
        ) : (
          <p className="text-[11px] text-faint">{receiverError ?? 'Asking the API…'}</p>
        )}
      </section>

      <section className="border-b border-line p-3">
        <div className="mb-1 flex items-center gap-2">
          <span className="label">Senders</span>
          <Pill>{roles.length}</Pill>
        </div>
        {roles.length === 0 ? (
          <p className="px-2 text-[11px] text-faint">Senders appear as they send telemetry: the Buswatch app, else the SDK role name, else anonymous.</p>
        ) : (
          roles.map(([role, count]) => (
            <div key={role} className="group relative">
              <Check checked={!hiddenRoles.includes(role)} onChange={() => onToggleRole(role)} count={count}>
                <span className={cx('font-mono', role === ANONYMOUS && 'italic')}>{role}</span>
              </Check>
              <button
                className="absolute right-10 top-1/2 -translate-y-1/2 rounded px-1 text-[10px] text-faint opacity-0 hover:text-fg focus:opacity-100 group-hover:opacity-100"
                onClick={() => onOnlyRole(role)}
                title={`Show only ${role}`}
              >
                only
              </button>
            </div>
          ))
        )}
      </section>

      <section className="border-b border-line p-3">
        <div className="mb-1 label">Telemetry types</div>
        {kinds.map((meta) => (
          <Check key={meta.kind} checked={!hiddenKinds.includes(meta.kind)} onChange={() => onToggleKind(meta.kind)} count={kindCounts[meta.kind] ?? 0} danger={meta.kind === 'exception'}>
            {meta.label}
          </Check>
        ))}
      </section>

      <section className="p-3">
        <div className="mb-1 label">Severity</div>
        {SEVERITIES.map((label, level) => (
          <Check key={label} checked={!hiddenSeverities.includes(level)} onChange={() => onToggleSeverity(level)} count={severityCounts[level] ?? 0} danger={level >= 3}>
            <span className="font-mono text-ghost">{level}</span> {label}
          </Check>
        ))}
        <p className="mt-1 px-2 text-[10px] text-faint">Applies to traces and exceptions; other types carry no severity.</p>
      </section>
    </SidePanel>
  )
}
