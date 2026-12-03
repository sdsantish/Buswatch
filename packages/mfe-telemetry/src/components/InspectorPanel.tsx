import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Copy, GitBranch, MousePointerClick } from 'lucide-react'
import { copyText, formatDateTime } from '@buswatch/shared-sdk'
import { EmptyState, Pill, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { KIND_META, SEVERITIES, SOURCE_ORIGIN, formatDuration, isFailure, roleOf, type TelemetryItem } from '../api'

function Row({ label, children, mono = true }: { label: string; children: ReactNode; mono?: boolean }) {
  return (
    <div className="flex min-w-0 gap-3 py-0.5 text-[11px]">
      <span className="w-[92px] shrink-0 text-faint">{label}</span>
      <span className={cx('min-w-0 flex-1 break-all text-fg', mono && 'font-mono')}>{children}</span>
    </div>
  )
}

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

function KeyValues({ values }: { values: Record<string, string | number> }) {
  const entries = Object.entries(values)
  if (entries.length === 0) return <p className="text-[11px] text-faint">None sent.</p>
  return (
    <table className="w-full table-fixed font-mono text-[11px]">
      <tbody>
        {entries.map(([key, value]) => (
          <tr key={key} className="border-t border-[rgba(255,255,255,0.04)] first:border-t-0">
            <td className="w-[40%] truncate py-1 pr-2 align-top text-[#93C5FD]" title={key}>{key}</td>
            <td className="break-all py-1 text-fg">{String(value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function InspectorPanel({ item, onCorrelate }: { item: TelemetryItem | null; onCorrelate: (operationId: string) => void }) {
  const [rawOpen, setRawOpen] = useState(false)

  if (!item) {
    return (
      <SidePanel id="telemetry.InspectorPanel" side="right" defaultWidth={400} className="flex flex-col bg-surface">
        <EmptyState icon={<MousePointerClick size={18} />} title="Select an item">
          Its stack trace, dependency details, custom dimensions and raw envelope appear here.
        </EmptyState>
      </SidePanel>
    )
  }

  const meta = KIND_META[item.kind]
  const failed = isFailure(item)

  return (
    <SidePanel id="telemetry.InspectorPanel" side="right" defaultWidth={400} className="flex flex-col overflow-y-auto bg-surface">
      <header className="space-y-1.5 border-b border-line px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className={cx('rounded border px-1 font-mono text-[9px] leading-4', meta.className)}>{meta.badge}</span>
          <span className="truncate text-xs font-medium text-fg" title={item.envelopeName}>{meta.singular}{item.baseType && <span className="font-normal text-faint"> · {item.baseType}</span>}</span>
        </div>
        <Row label="Time"><span title={`${item.time} (sent) · ${item.receivedAt} (received)`}>{formatDateTime(item.time)}</span></Row>
        <Row label="Sender">
          {roleOf(item)}
          {item.sourceFrom && <span className="text-faint"> · {SOURCE_ORIGIN[item.sourceFrom]}</span>}
        </Row>
        {(item.roleName || item.roleInstance) && (
          <Row label="Role name">
            {item.roleName ?? '—'}
            {item.roleInstance && <span className="text-faint"> · {item.roleInstance}</span>}
          </Row>
        )}
        {item.operationId && (
          <Row label="Operation ID">
            <span className="inline-flex items-center gap-1">
              {item.operationId}
              <button className="icon-btn h-5 w-5" onClick={() => void copyText(item.operationId!, 'Operation ID copied')} aria-label="Copy Operation ID">
                <Copy size={11} />
              </button>
              <button className="icon-btn h-5 w-5" onClick={() => onCorrelate(item.operationId!)} title="Correlate this operation" aria-label="Correlate">
                <GitBranch size={11} />
              </button>
            </span>
          </Row>
        )}
        {item.parentId && <Row label="Parent ID">{item.parentId}</Row>}
        {item.operationName && <Row label="Operation">{item.operationName}</Row>}
        {item.severity !== undefined && (
          <Row label="Severity">
            <Pill tone={item.severity >= 3 ? 'danger' : item.severity === 2 ? 'warn' : 'neutral'}>{item.severity} · {SEVERITIES[item.severity] ?? '?'}</Pill>
          </Row>
        )}
      </header>

      {item.kind === 'trace' && (
        <Section title="Message" action={<button className="icon-btn h-5 w-5" onClick={() => void copyText(item.message ?? '')} aria-label="Copy message"><Copy size={11} /></button>}>
          <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-fg">{item.message ?? <span className="text-faint">Empty message</span>}</pre>
        </Section>
      )}

      {item.exceptions?.map((exception, index) => (
        <Section
          key={index}
          title={index === 0 ? 'Exception' : `Inner exception ${index}`}
          action={exception.stack && <button className="icon-btn h-5 w-5" onClick={() => void copyText(exception.stack!, 'Stack trace copied')} aria-label="Copy stack trace"><Copy size={11} /></button>}
        >
          <p className="font-mono text-[11px] font-medium text-[#FCA5A5]">{exception.typeName ?? 'Exception'}</p>
          {exception.message && <p className="mt-1 whitespace-pre-wrap break-all text-[11px] text-fg">{exception.message}</p>}
          {exception.stack ? (
            <pre className="mt-2 max-h-[320px] overflow-auto whitespace-pre rounded border border-line bg-base p-2 font-mono text-[10px] leading-4 text-muted">{exception.stack}</pre>
          ) : (
            <p className="mt-1 text-[11px] text-faint">The SDK sent no stack trace.</p>
          )}
        </Section>
      ))}

      {(item.kind === 'dependency' || item.kind === 'request' || item.kind === 'pageview' || item.kind === 'availability') && (
        <Section title={item.kind === 'dependency' ? 'Dependency' : item.kind === 'request' ? 'Request' : 'Details'}>
          {item.dependencyType && <Row label="Type">{item.dependencyType}</Row>}
          {item.target && <Row label="Target">{item.target}</Row>}
          {item.name && <Row label="Name">{item.name}</Row>}
          {item.data && <Row label={item.kind === 'dependency' ? 'Command / URL' : 'Data'}>{item.data}</Row>}
          {item.url && <Row label="URL">{item.url}</Row>}
          {item.durationMs !== undefined && <Row label="Duration">{formatDuration(item.durationMs)} <span className="text-faint">({item.durationMs} ms)</span></Row>}
          {(item.resultCode !== undefined || item.success !== undefined) && (
            <Row label="Result">
              <Pill tone={failed ? 'danger' : 'ok'}>{item.resultCode ?? (item.success ? 'success' : 'failed')}</Pill>
              {item.success !== undefined && <span className="ml-2 text-faint">success={String(item.success)}</span>}
            </Row>
          )}
          {item.itemId && <Row label="Item ID">{item.itemId}</Row>}
        </Section>
      )}

      {item.metrics && item.metrics.length > 0 && (
        <Section title="Metrics">
          <KeyValues values={Object.fromEntries(item.metrics.map((metric) => [metric.name, metric.count ? `${metric.value} (count ${metric.count})` : metric.value]))} />
        </Section>
      )}

      <Section title={`Custom dimensions (${Object.keys(item.properties).length})`}>
        <KeyValues values={item.properties} />
      </Section>

      {item.measurements && Object.keys(item.measurements).length > 0 && (
        <Section title="Measurements">
          <KeyValues values={item.measurements} />
        </Section>
      )}

      <Section title={`Tags (${Object.keys(item.tags).length})`}>
        <KeyValues values={item.tags} />
      </Section>

      <section className="px-3 py-2.5">
        <div className="flex items-center justify-between">
          <button className="flex items-center gap-1 text-[11px] text-muted hover:text-fg" onClick={() => setRawOpen((value) => !value)} aria-expanded={rawOpen}>
            {rawOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />} Raw envelope
          </button>
          <button className="icon-btn h-5 w-5" onClick={() => void copyText(JSON.stringify(item.raw, null, 2), 'Envelope copied')} aria-label="Copy raw envelope">
            <Copy size={11} />
          </button>
        </div>
        {rawOpen && <pre className="mt-2 overflow-auto rounded border border-line bg-base p-2 font-mono text-[10px] leading-4 text-muted">{JSON.stringify(item.raw, null, 2)}</pre>}
      </section>
    </SidePanel>
  )
}
