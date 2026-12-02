import { useMemo, useRef, useState } from 'react'
import Editor, { type OnMount } from '@monaco-editor/react'
import { Bookmark, Braces, ChevronDown, CircleAlert, Dices, Plus, Send, Trash2, TriangleAlert, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { serviceBusClient, type Entity, type OutgoingMessage, type PropertyValue, type Target } from '../services/serviceBusClient'
import { copyText, uuid, validateJson } from '@buswatch/shared-sdk'
import { useStoredState } from '@buswatch/shared-sdk'
import { ConfirmDialog, cx, defineMonacoTheme, monacoBaseOptions, Pill, SidePanel } from '@buswatch/shared-sdk/ui'

export type PropType = 'string' | 'number' | 'boolean'

export interface PropRow {
  id: string
  key: string
  value: string
  type: PropType
}

export interface Draft {
  body: string
  contentType: string
  messageId: string
  correlationId: string
  sessionId: string
  subject: string
  properties: PropRow[]
}

interface Preset {
  id: string
  name: string
  savedAt: string
  /** El MessageId no se guarda: debe ser único por envío. */
  draft: Omit<Draft, 'messageId'>
}

export const EMPTY_DRAFT: Draft = {
  body: '{\n  \n}',
  contentType: 'application/json',
  messageId: '',
  correlationId: '',
  sessionId: '',
  subject: '',
  properties: [],
}

const isJsonType = (contentType: string) => /json/i.test(contentType) || contentType.trim() === ''

function propertyErrors(rows: PropRow[]): Map<string, string> {
  const errors = new Map<string, string>()
  const seen = new Set<string>()
  for (const row of rows) {
    const key = row.key.trim()
    if (!key) errors.set(row.id, 'Key is required')
    else if (seen.has(key)) errors.set(row.id, 'Duplicate key')
    else if (row.type === 'number' && (row.value.trim() === '' || !Number.isFinite(Number(row.value)))) errors.set(row.id, 'Not a number')
    else if (row.type === 'boolean' && !['true', 'false'].includes(row.value.trim())) errors.set(row.id, 'Use true or false')
    seen.add(key)
  }
  return errors
}

function toPropertyValue(row: PropRow): PropertyValue {
  if (row.type === 'number') return Number(row.value)
  if (row.type === 'boolean') return row.value.trim() === 'true'
  return row.value
}

export function Workbench({
  target,
  entity,
  draft,
  setDraft,
  onSent,
}: {
  target: Target
  entity?: Entity
  draft: Draft
  setDraft: (update: (previous: Draft) => Draft) => void
  onSent: () => void
}) {
  const [propsOpen, setPropsOpen] = useStoredState('buswatch.composer.propsOpen', true)
  const [presets, setPresets] = useStoredState<Preset[]>('buswatch.presets.v1', [])
  const [presetId, setPresetId] = useState('')
  const [savingName, setSavingName] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null)
  const sendRef = useRef<() => void>(() => undefined)

  const jsonMode = isJsonType(draft.contentType)
  const validation = useMemo(() => (jsonMode ? validateJson(draft.body) : { ok: true as const }), [draft.body, jsonMode])
  const propErrors = useMemo(() => propertyErrors(draft.properties), [draft.properties])
  const sessionSubs = (entity?.subscriptions ?? []).filter((sub) => sub.requiresSession)
  const missingSession = !draft.sessionId.trim() && (sessionSubs.length > 0 || !!entity?.requiresSession)
  const canSend = validation.ok && propErrors.size === 0 && !sending
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((previous) => ({ ...previous, [key]: value }))

  const send = async () => {
    if (!canSend) return
    setSending(true)
    try {
      const message: OutgoingMessage = {
        body: draft.body,
        contentType: draft.contentType.trim() || 'application/json',
        messageId: draft.messageId.trim() || undefined,
        correlationId: draft.correlationId,
        sessionId: draft.sessionId,
        subject: draft.subject,
        applicationProperties: draft.properties.length
          ? Object.fromEntries(draft.properties.map((row) => [row.key.trim(), toPropertyValue(row)]))
          : undefined,
      }
      const { messageId } = await serviceBusClient.send({ entityType: target.entityType, entityName: target.entityName }, message)
      toast.success(`Sent to ${target.entityName}`, {
        description: messageId,
        action: { label: 'Copy id', onClick: () => void copyText(messageId, 'MessageId copied') },
      })
      onSent()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Send failed')
    } finally {
      setSending(false)
    }
  }
  sendRef.current = () => void send()

  const format = () => {
    try {
      set('body', JSON.stringify(JSON.parse(draft.body), null, 2))
    } catch {
      toast.error('Fix the JSON before formatting')
    }
  }

  const jumpToError = () => {
    if (validation.ok || !validation.line || !editorRef.current) return
    const position = { lineNumber: validation.line, column: validation.column ?? 1 }
    editorRef.current.setPosition(position)
    editorRef.current.revealPositionInCenter(position)
    editorRef.current.focus()
  }

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => sendRef.current())
    editor.addCommand(monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF, () => editor.getAction('editor.action.formatDocument')?.run())
  }

  const loadPreset = (id: string) => {
    setPresetId(id)
    const preset = presets.find((item) => item.id === id)
    if (!preset) return
    setDraft(() => ({ ...EMPTY_DRAFT, ...preset.draft, messageId: '', properties: preset.draft.properties.map((row) => ({ ...row, id: uuid() })) }))
    toast.success(`Loaded “${preset.name}”`)
  }

  const savePreset = () => {
    const name = savingName?.trim()
    if (!name) return
    const { messageId: _omit, ...rest } = draft
    void _omit
    const existing = presets.find((preset) => preset.name.toLowerCase() === name.toLowerCase())
    const preset: Preset = { id: existing?.id ?? uuid(), name, savedAt: new Date().toISOString(), draft: rest }
    setPresets((previous) => [...previous.filter((item) => item.id !== preset.id), preset].sort((a, b) => a.name.localeCompare(b.name)))
    setPresetId(preset.id)
    setSavingName(null)
    toast.success(existing ? `Updated “${name}”` : `Saved “${name}”`)
  }

  const deletePreset = () => {
    const preset = presets.find((item) => item.id === presetId)
    setPresets((previous) => previous.filter((item) => item.id !== presetId))
    setPresetId('')
    setDeleteOpen(false)
    if (preset) toast.success(`Deleted “${preset.name}”`)
  }

  const deliveredTo = target.entityType === 'topic' ? entity?.subscriptions.length ?? 0 : 1

  return (
    <SidePanel id="service-bus.Workbench" side="right" defaultWidth={420} className="flex flex-col border-l border-line bg-surface">
      <header className="flex h-12 items-center justify-between border-b border-line px-4">
        <div className="min-w-0">
          <div className="label">Composer</div>
          <div className="truncate font-mono text-xs text-fg" title={target.entityName}>→ {target.entityName}</div>
        </div>
        <Pill title={target.entityType === 'topic' ? 'Every subscription of the topic receives a copy' : undefined}>
          {target.entityType === 'topic' ? `${deliveredTo} subscription${deliveredTo === 1 ? '' : 's'}` : 'queue'}
        </Pill>
      </header>

      <div className="flex items-center gap-1.5 border-b border-line px-3 py-2">
        {savingName === null ? (
          <>
            <select
              value={presetId}
              onChange={(event) => loadPreset(event.target.value)}
              className="input h-7 flex-1 cursor-pointer"
              aria-label="Saved payloads"
            >
              <option value="">{presets.length ? 'Saved payloads…' : 'No saved payloads yet'}</option>
              {presets.map((preset) => (
                <option key={preset.id} value={preset.id}>{preset.name}</option>
              ))}
            </select>
            <button
              className="icon-btn border border-line"
              onClick={() => setSavingName(presets.find((preset) => preset.id === presetId)?.name ?? '')}
              title="Save current payload and properties"
              aria-label="Save payload"
            >
              <Bookmark size={13} />
            </button>
            <button className="icon-btn border border-line" disabled={!presetId} onClick={() => setDeleteOpen(true)} title="Delete selected payload" aria-label="Delete saved payload">
              <Trash2 size={13} />
            </button>
          </>
        ) : (
          <form
            className="flex flex-1 items-center gap-1.5"
            onSubmit={(event) => {
              event.preventDefault()
              savePreset()
            }}
          >
            <input
              autoFocus
              value={savingName}
              onChange={(event) => setSavingName(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && setSavingName(null)}
              placeholder="Name this payload"
              className="input flex-1"
              maxLength={60}
            />
            <button className="btn btn-primary" type="submit" disabled={!savingName.trim()}>Save</button>
            <button className="icon-btn" type="button" onClick={() => setSavingName(null)} aria-label="Cancel">
              <X size={13} />
            </button>
          </form>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex items-center justify-between px-4 pb-1.5 pt-3">
          <span className="label">Body</span>
          <div className="flex items-center gap-1">
            <Pill tone={jsonMode ? (validation.ok ? 'ok' : 'danger') : 'neutral'}>
              {jsonMode ? (validation.ok ? 'valid JSON' : 'invalid JSON') : 'raw text'}
            </Pill>
            <button className="btn btn-ghost h-6 px-1.5" onClick={format} disabled={!jsonMode || !validation.ok} title="Prettify JSON (Shift+Alt+F)">
              <Braces size={12} /> Format
            </button>
          </div>
        </div>
        <div className={cx('mx-3 overflow-hidden rounded border', validation.ok ? 'border-line' : 'border-danger-line')}>
          <Editor
            height={260}
            language={jsonMode ? 'json' : 'plaintext'}
            value={draft.body}
            onChange={(value) => set('body', value ?? '')}
            theme="buswatch"
            beforeMount={defineMonacoTheme}
            onMount={onMount}
            options={{ ...monacoBaseOptions, lineNumbers: 'on', folding: true, formatOnPaste: false }}
          />
        </div>
        {!validation.ok && (
          <button onClick={jumpToError} className="mx-3 mt-1.5 flex items-start gap-1.5 rounded px-1 text-left text-[11px] text-[#FCA5A5] hover:bg-danger-soft">
            <CircleAlert size={12} className="mt-0.5 shrink-0" />
            <span>
              {validation.line ? <span className="font-mono">Ln {validation.line}, Col {validation.column} · </span> : null}
              {validation.message}
            </span>
          </button>
        )}

        <div className="mt-3 border-t border-line">
          <button
            className="flex h-9 w-full items-center justify-between px-4 text-left hover:bg-raised"
            onClick={() => setPropsOpen(!propsOpen)}
            aria-expanded={propsOpen}
          >
            <span className="label">Message properties</span>
            <span className="flex items-center gap-2">
              {(propErrors.size > 0 || missingSession) && <span className="h-1.5 w-1.5 rounded-full bg-warn" />}
              <ChevronDown size={13} className={cx('text-faint transition-transform duration-150', !propsOpen && '-rotate-90')} />
            </span>
          </button>
          {propsOpen && (
            <div className="space-y-2.5 px-4 pb-4">
              <Field label="MessageId" hint={entity?.duplicateDetectionWindow ? `Empty = random UUID. Duplicate detection is on (${entity.duplicateDetectionWindow}): reusing an Id drops the message silently.` : 'Empty = random UUID'}>
                <input value={draft.messageId} onChange={(event) => set('messageId', event.target.value)} placeholder="auto" className="input font-mono" spellCheck={false} />
                <button className="icon-btn border border-line" onClick={() => set('messageId', uuid())} title="Generate UUID" aria-label="Generate MessageId">
                  <Dices size={13} />
                </button>
              </Field>
              <Field label="CorrelationId">
                <input value={draft.correlationId} onChange={(event) => set('correlationId', event.target.value)} className="input font-mono" spellCheck={false} />
                <button className="icon-btn border border-line" onClick={() => set('correlationId', uuid())} title="Generate UUID" aria-label="Generate CorrelationId">
                  <Dices size={13} />
                </button>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="SessionId">
                  <input value={draft.sessionId} onChange={(event) => set('sessionId', event.target.value)} className={cx('input font-mono', missingSession && 'border-warn-line')} spellCheck={false} />
                </Field>
                <Field label="Subject / Label">
                  <input value={draft.subject} onChange={(event) => set('subject', event.target.value)} className="input font-mono" spellCheck={false} />
                </Field>
              </div>
              {missingSession && (
                <p className="flex gap-1.5 rounded border border-warn-line bg-warn-soft px-2.5 py-2 text-[11px] leading-4 text-warn">
                  <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                  <span>
                    {entity?.requiresSession ? 'This queue requires' : (
                      <>
                        <span className="font-mono">{sessionSubs.map((sub) => sub.name).join(', ')}</span> require{sessionSubs.length === 1 ? 's' : ''}
                      </>
                    )}{' '}
                    a SessionId. Without one, the emulator dead-letters that copy (“Session id is null”).
                  </span>
                </p>
              )}
              <Field label="Content-Type" hint={jsonMode ? undefined : 'Non-JSON content type: the body is sent as raw text without validation'}>
                <input value={draft.contentType} onChange={(event) => set('contentType', event.target.value)} list="content-types" className="input font-mono" spellCheck={false} />
                <datalist id="content-types">
                  <option value="application/json" />
                  <option value="text/plain" />
                  <option value="application/xml" />
                </datalist>
              </Field>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] text-faint">Custom properties</span>
                  <button
                    className="btn btn-ghost h-6 px-1.5"
                    onClick={() => set('properties', [...draft.properties, { id: uuid(), key: '', value: '', type: 'string' }])}
                  >
                    <Plus size={12} /> Add
                  </button>
                </div>
                {draft.properties.length === 0 ? (
                  <p className="rounded border border-dashed border-line px-2.5 py-2 text-[11px] text-ghost">No application properties.</p>
                ) : (
                  <div className="space-y-1">
                    {draft.properties.map((row) => {
                      const error = propErrors.get(row.id)
                      const update = (patch: Partial<PropRow>) =>
                        set('properties', draft.properties.map((item) => (item.id === row.id ? { ...item, ...patch } : item)))
                      return (
                        <div key={row.id}>
                          <div className="flex items-center gap-1">
                            <input value={row.key} onChange={(event) => update({ key: event.target.value })} placeholder="key" className={cx('input w-[34%] font-mono', error && 'border-danger-line')} spellCheck={false} />
                            <input value={row.value} onChange={(event) => update({ value: event.target.value })} placeholder="value" className="input flex-1 font-mono" spellCheck={false} />
                            <select value={row.type} onChange={(event) => update({ type: event.target.value as PropType })} className="input w-[74px] cursor-pointer px-1" aria-label="Value type">
                              <option value="string">string</option>
                              <option value="number">number</option>
                              <option value="boolean">bool</option>
                            </select>
                            <button className="icon-btn" onClick={() => set('properties', draft.properties.filter((item) => item.id !== row.id))} aria-label="Remove property">
                              <X size={12} />
                            </button>
                          </div>
                          {error && <p className="mt-0.5 text-[10px] text-[#FCA5A5]">{error}</p>}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <footer className="border-t border-line p-3">
        <button className="btn btn-primary h-8 w-full" disabled={!canSend} onClick={() => void send()}>
          <Send size={13} />
          {sending ? 'Sending…' : `Send to ${target.entityType}`}
          <span className="ml-1 rounded-sm bg-white/15 px-1 font-mono text-[10px]">Ctrl ↵</span>
        </button>
        <p className="mt-1.5 text-center text-[10px] text-faint">
          {!validation.ok ? 'Fix the JSON to enable sending' : propErrors.size ? 'Fix the custom properties to enable sending' : 'Publishing never consumes existing messages'}
        </p>
      </footer>

      <ConfirmDialog
        open={deleteOpen}
        title="Delete saved payload?"
        confirmLabel="Delete"
        onCancel={() => setDeleteOpen(false)}
        onConfirm={deletePreset}
      >
        <p>
          “{presets.find((preset) => preset.id === presetId)?.name}” will be removed from this browser’s saved payloads.
        </p>
      </ConfirmDialog>
    </SidePanel>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-faint">{label}</span>
      <span className="flex items-center gap-1">{children}</span>
      {hint && <span className="mt-1 block text-[10px] leading-[14px] text-ghost">{hint}</span>}
    </label>
  )
}
