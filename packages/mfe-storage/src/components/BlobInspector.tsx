import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import Editor, { type OnMount } from '@monaco-editor/react'
import { Copy, Download, Link, Plus, RefreshCcw, Save, Search, Table2, Trash2, Type, X } from 'lucide-react'
import { copyText, formatBytes, formatDateTime, networkFailure, responseFailure, toast, uuid } from '@buswatch/shared-sdk'
import { ConfirmDialog, EmptyState, ErrorBanner, Pill, cx, defineMonacoTheme, monacoBaseOptions, SidePanel } from '@buswatch/shared-sdk/ui'
import { azuriteService, blobKind, METADATA_KEY, type BlobProperties } from '../services/azuriteService'
import { KindIcon } from './HierarchyExplorer'

const TEXT_PREVIEW_LIMIT = 2 * 1024 * 1024

export function BlobInspector({
  container,
  name,
  onClose,
  onDeleted,
  onReplace,
}: {
  container: string
  name: string
  onClose: () => void
  onDeleted: () => void
  onReplace: (file: File) => void
}) {
  const [tab, setTab] = useState<'preview' | 'properties'>('preview')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const replaceInput = useRef<HTMLInputElement>(null)
  const props = useQuery({ queryKey: ['blob', 'props', container, name], queryFn: () => azuriteService.properties(container, name) })
  const kind = blobKind(name, props.data?.contentType)

  const remove = useMutation({
    mutationFn: () => azuriteService.remove(container, name),
    onSuccess: () => {
      toast.success(`Deleted ${name}`)
      setConfirmDelete(false)
      onDeleted()
    },
    onError: (error) => toast.error(error.message),
  })

  const copySas = async () => {
    try {
      const { url, expiresOn } = await azuriteService.sasUrl(container, name)
      await copyText(url, `Read-only URL copied (expires ${new Date(expiresOn).toLocaleTimeString()})`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to create URL')
    }
  }

  return (
    <SidePanel id="storage.BlobInspector" side="right" defaultWidth={440} className="flex animate-slide-in flex-col border-l border-line bg-surface">
      <header className="flex h-12 items-center gap-2 border-b border-line px-3">
        <KindIcon kind={kind} size={15} />
        <div className="min-w-0 flex-1">
          <div className="label">Blob</div>
          <div className="truncate font-mono text-xs" title={name}>{name}</div>
        </div>
        <button className="icon-btn" onClick={() => void copyText(name, 'Blob name copied')} title="Copy name" aria-label="Copy blob name">
          <Copy size={13} />
        </button>
        <button className="icon-btn" onClick={onClose} title="Close (back to upload)" aria-label="Close inspector">
          <X size={14} />
        </button>
      </header>

      <div className="flex gap-4 border-b border-line px-4" role="tablist">
        {([
          ['preview', 'Preview'],
          ['properties', 'Properties & Metadata'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cx('relative h-9 text-xs font-medium transition-colors', tab === id ? 'text-fg' : 'text-faint hover:text-muted')}
          >
            {label}
            {id === 'properties' && props.data && Object.keys(props.data.metadata).length > 0 && (
              <span className="ml-1.5"><Pill>{Object.keys(props.data.metadata).length}</Pill></span>
            )}
            {tab === id && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-act" />}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {props.isError ? (
          <div className="p-4"><ErrorBanner>{props.error.message}</ErrorBanner></div>
        ) : !props.data ? (
          <div className="m-4 h-40 animate-pulse rounded bg-raised" />
        ) : tab === 'preview' ? (
          <Preview container={container} properties={props.data} />
        ) : (
          <PropertiesPanel container={container} properties={props.data} onCopySas={() => void copySas()} />
        )}
      </div>

      <footer className="grid grid-cols-3 gap-2 border-t border-line p-3">
        <a className="btn" href={azuriteService.contentUrl(container, name, true)} download={name.split('/').pop()}>
          <Download size={12} /> Download
        </a>
        <button className="btn" onClick={() => replaceInput.current?.click()} title="Upload a file that replaces this blob (same name)">
          <RefreshCcw size={12} /> Replace
        </button>
        <input
          ref={replaceInput}
          type="file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) onReplace(file)
            event.target.value = ''
          }}
        />
        <button className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
          <Trash2 size={12} /> Delete
        </button>
      </footer>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete blob?"
        confirmLabel="Delete blob"
        busy={remove.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => remove.mutate()}
      >
        <p>
          <span className="break-all font-mono text-fg">{container}/{name}</span> is permanently removed from Azurite.
        </p>
      </ConfirmDialog>
    </SidePanel>
  )
}

// ------------------------------------------------------------------ preview

function Preview({ container, properties }: { container: string; properties: BlobProperties }) {
  const kind = blobKind(properties.name, properties.contentType)
  const textual = kind === 'json' || kind === 'text' || kind === 'csv'
  const tooLarge = textual && properties.contentLength > TEXT_PREVIEW_LIMIT
  const content = useQuery({
    queryKey: ['blob', 'content', container, properties.name, properties.etag],
    queryFn: async () => {
      const url = azuriteService.contentUrl(container, properties.name)
      const response = await fetch(url).catch((error: unknown) => {
        throw networkFailure('GET', url, error)
      })
      if (!response.ok) throw await responseFailure(response, 'GET', url)
      return response.text()
    },
    enabled: textual && !tooLarge,
  })

  if (kind === 'image') {
    return (
      <div className="m-3 grid place-items-center rounded border border-line bg-[repeating-conic-gradient(#11151C_0%_25%,#0C0F14_0%_50%)] bg-[length:16px_16px] p-3">
        <img src={azuriteService.contentUrl(container, properties.name)} alt={properties.name} className="max-h-[60vh] max-w-full object-contain" />
      </div>
    )
  }
  if (kind === 'binary') return <BinaryPreview container={container} properties={properties} />
  if (tooLarge) {
    return (
      <EmptyState icon={<Type size={18} />} title="Too large to preview">
        Text previews are limited to {formatBytes(TEXT_PREVIEW_LIMIT)}. Download it instead.
      </EmptyState>
    )
  }
  if (content.isError) return <div className="p-4"><ErrorBanner>{content.error.message}</ErrorBanner></div>
  if (content.data === undefined) return <div className="m-4 h-40 animate-pulse rounded bg-raised" />
  if (kind === 'json') return <JsonPreview text={content.data} />
  if (kind === 'csv') return <CsvPreview text={content.data} />
  return <TextPreview text={content.data} />
}

function JsonPreview({ text }: { text: string }) {
  const formatted = useMemo(() => {
    try {
      return { ok: true as const, text: JSON.stringify(JSON.parse(text), null, 2) }
    } catch (error) {
      return { ok: false as const, text, error: error instanceof Error ? error.message : 'Invalid JSON' }
    }
  }, [text])
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null)
  const decorations = useRef<string[]>([])
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<{ count: number; index: number }>({ count: 0, index: 0 })

  // Búsqueda de claves/valores con los matches del modelo de Monaco (resaltados + navegación).
  const search = (value: string, step = 0) => {
    const editor = editorRef.current
    const model = editor?.getModel()
    if (!editor || !model) return
    if (!value) {
      decorations.current = editor.deltaDecorations(decorations.current, [])
      setMatches({ count: 0, index: 0 })
      return
    }
    const found = model.findMatches(value, false, false, false, null, false)
    decorations.current = editor.deltaDecorations(
      decorations.current,
      found.map((match) => ({ range: match.range, options: { inlineClassName: 'bg-[#F59E0B40] rounded-sm' } })),
    )
    const index = found.length ? (matches.index + step + found.length) % found.length : 0
    setMatches({ count: found.length, index })
    if (found[index]) {
      editor.revealRangeInCenter(found[index].range)
      editor.setSelection(found[index].range)
    }
  }

  return (
    <div className="flex h-full min-h-[300px] flex-col gap-2 p-3">
      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setMatches((previous) => ({ ...previous, index: 0 }))
              search(event.target.value)
            }}
            onKeyDown={(event) => event.key === 'Enter' && search(query, event.shiftKey ? -1 : 1)}
            placeholder="Find key or value (Enter: next)"
            className="input pl-7"
            spellCheck={false}
          />
        </div>
        <span className="w-14 text-right font-mono text-[10px] text-faint">{query ? `${matches.count ? matches.index + 1 : 0}/${matches.count}` : ''}</span>
        <button className="btn btn-ghost h-7 px-2" onClick={() => void copyText(formatted.text, 'Formatted JSON copied')} disabled={!formatted.ok}>
          <Copy size={12} /> Copy formatted
        </button>
      </div>
      {!formatted.ok && <ErrorBanner>Not valid JSON ({formatted.error}). Showing raw content.</ErrorBanner>}
      <div className="min-h-0 flex-1 overflow-hidden rounded border border-line">
        <Editor
          height="100%"
          language="json"
          value={formatted.text}
          theme="buswatch"
          beforeMount={defineMonacoTheme}
          onMount={(editor) => (editorRef.current = editor)}
          options={{ ...monacoBaseOptions, readOnly: true, domReadOnly: true, lineNumbers: 'on', folding: true }}
        />
      </div>
    </div>
  )
}

function TextPreview({ text }: { text: string }) {
  return (
    <div className="h-full min-h-[300px] p-3">
      <div className="h-full overflow-hidden rounded border border-line">
        <Editor
          height="100%"
          language="plaintext"
          value={text}
          theme="buswatch"
          beforeMount={defineMonacoTheme}
          options={{ ...monacoBaseOptions, readOnly: true, domReadOnly: true, lineNumbers: 'on', wordWrap: 'on' }}
        />
      </div>
    </div>
  )
}

/** CSV con comillas dobles (RFC 4180): campos entrecomillados, comillas escapadas y saltos de línea dentro. */
function parseCsv(text: string, delimiter: string, limit: number): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let index = 0; index < text.length && rows.length < limit; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === delimiter) {
      row.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += char
  }
  if ((field || row.length) && rows.length < limit) rows.push([...row, field])
  return rows
}

function CsvPreview({ text }: { text: string }) {
  const [mode, setMode] = useState<'table' | 'raw'>('table')
  const delimiter = useMemo(() => {
    const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
    return [',', ';', '\t', '|'].reduce((best, candidate) => (firstLine.split(candidate).length > firstLine.split(best).length ? candidate : best), ',')
  }, [text])
  const rows = useMemo(() => parseCsv(text, delimiter, 501), [text, delimiter])
  const [header, ...body] = rows

  return (
    <div className="flex h-full min-h-[300px] flex-col gap-2 p-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] text-faint">
          {body.length}{rows.length > 500 ? '+' : ''} rows · delimiter “{delimiter === '\t' ? '\\t' : delimiter}”
        </span>
        <div className="flex rounded border border-line bg-base p-0.5">
          {([
            ['table', 'Table', <Table2 key="i" size={11} />],
            ['raw', 'Raw', <Type key="i" size={11} />],
          ] as const).map(([id, label, icon]) => (
            <button
              key={id}
              onClick={() => setMode(id)}
              className={cx('flex h-6 items-center gap-1 rounded-sm px-2 text-[11px]', mode === id ? 'bg-raised text-fg' : 'text-faint hover:text-muted')}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>
      </div>
      {mode === 'raw' ? (
        <div className="min-h-0 flex-1"><TextPreview text={text} /></div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto rounded border border-line">
          <table className="min-w-full text-[11px]">
            <thead className="sticky top-0 bg-raised">
              <tr>
                {(header ?? []).map((cell, index) => (
                  <th key={index} className="whitespace-nowrap border-b border-line px-2 py-1.5 text-left font-mono font-medium text-fg">{cell}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-b border-white/[0.05] hover:bg-raised">
                  {row.map((cell, index) => (
                    <td key={index} className="max-w-[220px] truncate whitespace-nowrap px-2 py-1 font-mono text-muted" title={cell}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function BinaryPreview({ container, properties }: { container: string; properties: BlobProperties }) {
  const head = useQuery({
    queryKey: ['blob', 'bytes', container, properties.name, properties.etag],
    queryFn: () => azuriteService.headBytes(container, properties.name, 256),
  })
  const bytes = useMemo(() => (head.data ? Uint8Array.from(atob(head.data.base64), (char) => char.charCodeAt(0)) : new Uint8Array()), [head.data])
  const lines = useMemo(() => {
    const result: string[] = []
    for (let offset = 0; offset < bytes.length; offset += 12) {
      const chunk = [...bytes.slice(offset, offset + 12)]
      const hex = chunk.map((byte) => byte.toString(16).padStart(2, '0')).join(' ').padEnd(35, ' ')
      const ascii = chunk.map((byte) => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.')).join('')
      result.push(`${offset.toString(16).padStart(8, '0')}  ${hex}  ${ascii}`)
    }
    return result
  }, [bytes])

  return (
    <div className="space-y-3 p-3">
      <div className="rounded border border-line bg-base px-3 py-2 text-xs">
        <div className="flex justify-between"><span className="text-faint">Size</span><span className="font-mono">{formatBytes(properties.contentLength)}</span></div>
        <div className="flex justify-between"><span className="text-faint">Content-Type</span><span className="font-mono">{properties.contentType ?? '—'}</span></div>
      </div>
      <div>
        <div className="label mb-1.5">First {head.data?.read ?? 256} bytes</div>
        {head.isError ? (
          <ErrorBanner>{head.error.message}</ErrorBanner>
        ) : !head.data ? (
          <div className="h-32 animate-pulse rounded bg-raised" />
        ) : head.data.read === 0 ? (
          <p className="text-xs text-faint">Empty blob.</p>
        ) : (
          <pre className="overflow-x-auto rounded border border-line bg-base p-2 font-mono text-[10px] leading-4 text-muted">{lines.join('\n')}</pre>
        )}
      </div>
      <a className="btn w-full" href={azuriteService.contentUrl(container, properties.name, true)} download={properties.name.split('/').pop()}>
        <Download size={12} /> Download {formatBytes(properties.contentLength)}
      </a>
    </div>
  )
}

// ------------------------------------------------------------------ properties & metadata

type MetaRow = { id: string; key: string; value: string }

function PropertiesPanel({ container, properties, onCopySas }: { container: string; properties: BlobProperties; onCopySas: () => void }) {
  const toRows = (metadata: Record<string, string>) => Object.entries(metadata).map(([key, value]) => ({ id: uuid(), key, value }))
  const [rows, setRows] = useState<MetaRow[]>(() => toRows(properties.metadata))
  useEffect(() => setRows(toRows(properties.metadata)), [properties.etag, properties.metadata])

  const errors = useMemo(() => {
    const result = new Map<string, string>()
    const seen = new Set<string>()
    for (const row of rows) {
      const key = row.key.trim().toLowerCase()
      if (!row.key.trim()) result.set(row.id, 'Key is required')
      else if (!METADATA_KEY.test(row.key.trim())) result.set(row.id, 'Letters, digits and _; cannot start with a digit')
      else if (seen.has(key)) result.set(row.id, 'Duplicate key (keys are case-insensitive)')
      seen.add(key)
    }
    return result
  }, [rows])
  const next = Object.fromEntries(rows.map((row) => [row.key.trim(), row.value]))
  const dirty = JSON.stringify(next) !== JSON.stringify(properties.metadata)

  const save = useMutation({
    mutationFn: () => azuriteService.setMetadata(container, properties.name, next),
    onSuccess: () => toast.success('Metadata saved', { description: `${rows.length} key${rows.length === 1 ? '' : 's'} on ${properties.name}` }),
    onError: (error) => toast.error(error.message),
  })

  const fields: Array<[string, string | undefined, boolean?]> = [
    ['ETag', properties.etag, true],
    ['Content-Type', properties.contentType],
    ['Content-Length', `${formatBytes(properties.contentLength)} (${properties.contentLength.toLocaleString()} B)`],
    ['Blob type', properties.blobType],
    ['Access tier', properties.accessTier],
    ['Created', formatDateTime(properties.createdOn)],
    ['Last modified', formatDateTime(properties.lastModified)],
    ['Content-MD5', properties.contentMD5, true],
  ]

  return (
    <div className="space-y-4 p-4">
      <dl className="grid grid-cols-[104px_1fr] gap-x-3 gap-y-1.5 text-xs">
        {fields.map(([label, value, copyable]) => (
          <div key={label} className="contents">
            <dt className="text-faint">{label}</dt>
            <dd className="group flex min-w-0 items-center gap-1">
              <span className={cx('min-w-0 truncate font-mono text-[11px]', value ? 'text-fg' : 'text-ghost')} title={value}>{value || '—'}</span>
              {copyable && value && (
                <button className="icon-btn h-5 w-5 opacity-0 group-hover:opacity-100" onClick={() => void copyText(value, `${label} copied`)} aria-label={`Copy ${label}`}>
                  <Copy size={11} />
                </button>
              )}
            </dd>
          </div>
        ))}
      </dl>

      <div>
        <div className="label mb-1.5">URL</div>
        <div className="flex items-center gap-1.5">
          <code className="min-w-0 flex-1 truncate rounded border border-line bg-base px-2 py-1.5 font-mono text-[11px] text-muted" title={properties.url}>{properties.url}</code>
          <button className="icon-btn border border-line" onClick={() => void copyText(properties.url, 'Blob URL copied')} title="Copy URL" aria-label="Copy URL">
            <Copy size={12} />
          </button>
          <button className="icon-btn border border-line" onClick={onCopySas} title="Copy read-only SAS URL (1 hour)" aria-label="Copy SAS URL">
            <Link size={12} />
          </button>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="label">Metadata</span>
          <button className="btn btn-ghost h-6 px-1.5" onClick={() => setRows([...rows, { id: uuid(), key: '', value: '' }])}>
            <Plus size={12} /> Add
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="rounded border border-dashed border-line px-2.5 py-2 text-[11px] text-ghost">No custom metadata.</p>
        ) : (
          <div className="space-y-1">
            {rows.map((row) => (
              <div key={row.id}>
                <div className="flex items-center gap-1">
                  <input
                    value={row.key}
                    onChange={(event) => setRows(rows.map((item) => (item.id === row.id ? { ...item, key: event.target.value } : item)))}
                    placeholder="key"
                    className={cx('input w-[40%] font-mono', errors.has(row.id) && 'border-danger-line')}
                    spellCheck={false}
                  />
                  <input
                    value={row.value}
                    onChange={(event) => setRows(rows.map((item) => (item.id === row.id ? { ...item, value: event.target.value } : item)))}
                    placeholder="value"
                    className="input flex-1 font-mono"
                    spellCheck={false}
                  />
                  <button className="icon-btn" onClick={() => setRows(rows.filter((item) => item.id !== row.id))} aria-label="Remove metadata key">
                    <X size={12} />
                  </button>
                </div>
                {errors.get(row.id) && <p className="mt-0.5 text-[10px] text-[#FCA5A5]">{errors.get(row.id)}</p>}
              </div>
            ))}
          </div>
        )}
        {dirty && (
          <div className="mt-2 flex justify-end gap-1.5">
            <button className="btn btn-ghost" onClick={() => setRows(toRows(properties.metadata))}>Discard</button>
            <button className="btn btn-primary" onClick={() => save.mutate()} disabled={errors.size > 0 || save.isPending}>
              <Save size={12} /> {save.isPending ? 'Saving…' : 'Save metadata'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
