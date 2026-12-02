import { useState, type ReactNode } from 'react'
import Editor from '@monaco-editor/react'
import { ArrowLeft, ArrowUpRight, Copy, Database, PencilLine, RotateCcw, Send, Trash2, Waypoints } from 'lucide-react'
import { getBus, toast } from '@buswatch/shared-sdk'
import { bodyAsText, findBlobReferences, serviceBusClient, type Message, type PropertyValue, type SubQueue, type Target } from '../services/serviceBusClient'
import { copyText, formatDateTime, uuid } from '@buswatch/shared-sdk'
import { ConfirmDialog, defineMonacoTheme, monacoBaseOptions, Pill, SidePanel } from '@buswatch/shared-sdk/ui'

/** Propiedades que añade el broker al mandar a DLQ; no se reenvían. */
const BROKER_PROPERTIES = new Set(['DeadLetterReason', 'DeadLetterErrorDescription'])

export function replayableProperties(message: Message): Record<string, PropertyValue> | undefined {
  const entries = Object.entries(message.applicationProperties ?? {}).filter(
    (entry): entry is [string, PropertyValue] =>
      !BROKER_PROPERTIES.has(entry[0]) && ['string', 'number', 'boolean'].includes(typeof entry[1]),
  )
  return entries.length ? Object.fromEntries(entries) : undefined
}

export function MessageDetail({
  message,
  target,
  subQueue,
  inWindow,
  messagesAhead,
  onClose,
  onChanged,
  onOpenInComposer,
}: {
  message: Message
  target: Target
  subQueue: SubQueue
  inWindow: boolean
  messagesAhead: { count: number; atLeast: boolean }
  onClose: () => void
  onChanged: (removedSeq?: string) => void
  onOpenInComposer: (message: Message) => void
}) {
  const [busy, setBusy] = useState<'replay' | 'resubmit' | 'delete' | null>(null)
  const [confirm, setConfirm] = useState<'delete' | 'resubmit' | null>(null)
  const isDlq = subQueue === 'deadLetter'
  const text = bodyAsText(message)
  const sendTarget: Target = { entityType: target.entityType, entityName: target.entityName }

  const replay = async () => {
    const result = await serviceBusClient.send(sendTarget, {
      body: text,
      contentType: message.contentType,
      // MessageId nuevo: los topics tienen detección de duplicados (5 min) y descartarían una copia exacta.
      messageId: uuid(),
      correlationId: message.correlationId,
      sessionId: message.sessionId,
      subject: message.subject,
      applicationProperties: replayableProperties(message),
    })
    return result.messageId
  }

  const run = async (kind: 'replay' | 'resubmit' | 'delete') => {
    setBusy(kind)
    try {
      if (kind === 'replay') {
        const id = await replay()
        toast.success('Replayed to topic', { description: id })
        onChanged()
      } else if (kind === 'resubmit') {
        const id = await replay()
        const result = await serviceBusClient.deleteMessage(target, 'deadLetter', message.sequenceNumber!, undefined)
        if (result.deleted) toast.success('Resubmitted and removed from DLQ', { description: id })
        else toast.warning('Resubmitted, but the DLQ copy was not found to remove', { description: id })
        onChanged(result.deleted ? message.sequenceNumber : undefined)
      } else {
        const result = await serviceBusClient.deleteMessage(target, subQueue, message.sequenceNumber!, message.sessionId)
        if (result.deleted) {
          toast.success(`Message #${message.sequenceNumber} completed`, { description: `${result.scanned} scanned` })
          onChanged(message.sequenceNumber)
        } else {
          toast.error('Message not found — it may have been consumed already', { description: `${result.scanned} scanned` })
          onChanged()
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Action failed')
    } finally {
      setBusy(null)
      setConfirm(null)
    }
  }

  const properties = Object.entries(message.applicationProperties ?? {})
  const blobRefs = findBlobReferences(message)

  return (
    <SidePanel id="service-bus.MessageDetail" side="right" defaultWidth={420} className="flex animate-slide-in flex-col border-l border-line bg-surface">
      <header className="flex h-12 items-center gap-2 border-b border-line px-3">
        <button className="icon-btn" onClick={onClose} title="Back to composer (Esc)" aria-label="Back to composer">
          <ArrowLeft size={14} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="label">{isDlq ? 'Dead-letter message' : 'Message'}</div>
          <div className="truncate font-mono text-xs text-fg" title={message.messageId}>#{message.sequenceNumber} · {message.messageId}</div>
        </div>
        {!inWindow && <Pill tone="warn" title="No longer in the loaded window: it was consumed, deleted or pushed out">gone</Pill>}
        <button
          className="icon-btn"
          onClick={() => {
            const correlationId = message.correlationId || message.messageId
            getBus().emit('trace:correlate', { correlationId, source: 'service-bus', at: new Date().toISOString() })
          }}
          title={`Trace this ${message.correlationId ? 'CorrelationId' : 'MessageId'} across modules`}
          aria-label="Trace across modules"
        >
          <Waypoints size={14} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <dl className="grid grid-cols-[112px_1fr] gap-x-3 gap-y-1.5 border-b border-line px-4 py-3 text-xs">
          <Meta label="MessageId" value={message.messageId} copy />
          <Meta label="Sequence" value={message.sequenceNumber} />
          <Meta label="Enqueued" value={formatDateTime(message.enqueuedTimeUtc)} />
          <Meta label="Delivery count" value={String(message.deliveryCount ?? 0)} />
          <Meta label="CorrelationId" value={message.correlationId} copy />
          <Meta label="SessionId" value={message.sessionId} copy />
          <Meta label="Subject" value={message.subject} />
          <Meta label="Content-Type" value={message.contentType} />
          {isDlq && <Meta label="DLQ reason" value={message.deadLetterReason} tone="warn" />}
          {isDlq && <Meta label="DLQ detail" value={message.deadLetterErrorDescription} tone="warn" wrap />}
        </dl>

        <Section
          title="Body"
          aside={
            <>
              <Pill>{message.bodyKind}</Pill>
              <button className="icon-btn h-6 w-6" onClick={() => void copyText(text, 'Body copied')} title="Copy body" aria-label="Copy body">
                <Copy size={12} />
              </button>
            </>
          }
        >
          <div className="overflow-hidden rounded border border-line">
            <Editor
              height={Math.min(360, Math.max(120, text.split('\n').length * 19 + 24))}
              language={message.bodyKind === 'json' ? 'json' : 'plaintext'}
              value={text}
              theme="buswatch"
              beforeMount={defineMonacoTheme}
              options={{ ...monacoBaseOptions, readOnly: true, domReadOnly: true, lineNumbers: 'on', folding: true }}
            />
          </div>
        </Section>

        {blobRefs.length > 0 && (
          <Section title="Linked resources" aside={<Pill>{blobRefs.length}</Pill>}>
            <ul className="space-y-1">
              {blobRefs.map((ref) => (
                <li key={`${ref.container}/${ref.blob}`} className="flex items-center gap-2 rounded border border-line bg-base px-2 py-1.5">
                  <Database size={12} className="shrink-0 text-faint" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-[11px] text-fg" title={`${ref.container}/${ref.blob}`}>
                      {ref.container}/{ref.blob}
                    </span>
                    <span className="block truncate text-[10px] text-ghost">found in {ref.source}</span>
                  </span>
                  <button
                    className="btn btn-ghost h-6 px-1.5"
                    onClick={() => getBus().emit('shell:navigate', { module: 'storage', params: { container: ref.container, blob: ref.blob } })}
                    title="Open this blob in the Storage module"
                  >
                    Storage <ArrowUpRight size={11} />
                  </button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Application properties" aside={<Pill>{properties.length}</Pill>}>
          {properties.length === 0 ? (
            <p className="text-xs text-ghost">No custom properties.</p>
          ) : (
            <table className="w-full table-fixed text-xs">
              <tbody>
                {properties.map(([key, value]) => (
                  <tr key={key} className="border-b border-white/[0.05] last:border-0">
                    <td className="w-[40%] truncate py-1.5 pr-2 font-mono text-[11px] text-muted" title={key}>{key}</td>
                    <td className="truncate py-1.5 font-mono text-[11px] text-fg" title={String(value)}>
                      {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                      <span className="ml-1.5 text-ghost">{typeof value}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>

      <footer className="grid grid-cols-2 gap-2 border-t border-line p-3">
        {isDlq ? (
          <button className="btn btn-primary" disabled={!!busy} onClick={() => setConfirm('resubmit')} title="Send a copy to the topic and remove it from the DLQ">
            <RotateCcw size={12} /> {busy === 'resubmit' ? 'Resubmitting…' : 'Resubmit'}
          </button>
        ) : (
          <button className="btn btn-primary" disabled={!!busy} onClick={() => void run('replay')} title="Send a copy (new MessageId) to the topic — every subscription receives it">
            <Send size={12} /> {busy === 'replay' ? 'Replaying…' : 'Replay'}
          </button>
        )}
        <button className="btn" onClick={() => onOpenInComposer(message)} title="Load body and properties into the composer">
          <PencilLine size={12} /> Open in composer
        </button>
        <button className="btn" onClick={() => void copyText(JSON.stringify(message, null, 2), 'Message JSON copied')} title="Copy the whole message (metadata + body) as JSON">
          <Copy size={12} /> Copy JSON
        </button>
        <button className="btn btn-danger" disabled={!!busy || !inWindow} onClick={() => setConfirm('delete')} title="Complete (remove) this message">
          <Trash2 size={12} /> {busy === 'delete' ? 'Deleting…' : 'Complete / delete'}
        </button>
        {isDlq && (
          <button className="btn col-span-2" disabled={!!busy} onClick={() => void run('replay')} title="Send a copy to the topic and keep the DLQ copy">
            <Send size={12} /> Replay without removing
          </button>
        )}
      </footer>

      <ConfirmDialog
        open={confirm === 'delete'}
        title={`Delete message #${message.sequenceNumber}?`}
        confirmLabel="Complete message"
        busy={busy === 'delete'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void run('delete')}
      >
        <p>
          It will be received with peek-lock and completed from the <strong className="text-fg">{isDlq ? 'dead-letter' : 'active'}</strong> subqueue. This
          can’t be undone.
        </p>
        {messagesAhead.count > 0 && (
          <p className="rounded border border-warn-line bg-warn-soft px-2.5 py-2 text-warn">
            Service Bus can’t complete by sequence number, so the {messagesAhead.atLeast ? 'at least ' : ''}
            {messagesAhead.count} older message{messagesAhead.count === 1 ? '' : 's'} ahead of it will be locked during the scan and
            released afterwards, adding 1 to their DeliveryCount.
          </p>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirm === 'resubmit'}
        title="Resubmit from dead-letter?"
        confirmLabel="Resubmit"
        tone="primary"
        busy={busy === 'resubmit'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void run('resubmit')}
      >
        <p>
          A copy with a new MessageId is sent to <span className="font-mono text-fg">{target.entityName}</span>, so every subscription of the
          topic receives it. Then the DLQ copy is completed.
        </p>
        {message.deadLetterReason?.toLowerCase().includes('session') && !message.sessionId && (
          <p className="rounded border border-warn-line bg-warn-soft px-2.5 py-2 text-warn">
            This message was dead-lettered for missing SessionId. Resubmitting it as is will dead-letter it again — open it in the composer and set a
            SessionId instead.
          </p>
        )}
      </ConfirmDialog>
    </SidePanel>
  )
}

function Meta({ label, value, copy, tone, wrap }: { label: string; value?: string; copy?: boolean; tone?: 'warn'; wrap?: boolean }) {
  return (
    <>
      <dt className="pt-0.5 text-faint">{label}</dt>
      <dd className="group flex min-w-0 items-start gap-1">
        <span
          className={`min-w-0 font-mono text-[11px] ${wrap ? 'break-words' : 'truncate'} ${value ? (tone === 'warn' ? 'text-warn' : 'text-fg') : 'text-ghost'}`}
          title={value}
        >
          {value || '—'}
        </span>
        {copy && value && (
          <button
            className="icon-btn h-5 w-5 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            onClick={() => void copyText(value, `${label} copied`)}
            aria-label={`Copy ${label}`}
          >
            <Copy size={11} />
          </button>
        )}
      </dd>
    </>
  )
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-line px-4 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="label">{title}</h3>
        <div className="flex items-center gap-1">{aside}</div>
      </div>
      {children}
    </section>
  )
}
