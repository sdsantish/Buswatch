import { useMemo, useRef, useState, type DragEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Editor from '@monaco-editor/react'
import { ArrowDown, ArrowUp, CloudUpload, Copy, Download, File, FileImage, FileJson, FileText, Link, RefreshCw, Search, Trash2, Upload, Waypoints, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { blobApi, type BlobSummary } from '../api'
import { copyText, formatBytes, formatDateTime, formatRelative } from '@buswatch/shared-sdk'
import { useNow } from '@buswatch/shared-sdk'
import { ConfirmDialog, cx, defineMonacoTheme, EmptyState, ErrorBanner, monacoBaseOptions, Pill } from '@buswatch/shared-sdk/ui'

type SortKey = 'name' | 'size' | 'lastModified' | 'contentType'
type PreviewKind = 'image' | 'json' | 'text' | 'none'

const TEXT_PREVIEW_LIMIT = 2 * 1024 * 1024
const TEXT_EXTENSIONS = /\.(txt|log|csv|tsv|xml|md|ya?ml|ini|env|properties|html?|css|js|ts|sql|sh|ps1)$/i

function previewKind(blob: BlobSummary): PreviewKind {
  const type = blob.contentType ?? ''
  if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i.test(blob.name)) return 'image'
  if (/json/i.test(type) || /\.json$/i.test(blob.name)) return 'json'
  if (type.startsWith('text/') || /xml|yaml|csv/.test(type) || TEXT_EXTENSIONS.test(blob.name)) return 'text'
  return 'none'
}

function BlobIcon({ blob }: { blob: BlobSummary }) {
  const kind = previewKind(blob)
  const className = 'shrink-0 text-faint'
  if (kind === 'image') return <FileImage size={13} className={className} />
  if (kind === 'json') return <FileJson size={13} className={className} />
  if (kind === 'text') return <FileText size={13} className={className} />
  return <File size={13} className={className} />
}

export function BlobBrowser({
  container,
  selected,
  onSelect,
  filter,
  onFilterChange,
  tracedId,
}: {
  container: string
  selected: string | null
  onSelect: (name: string | null) => void
  filter: string
  onFilterChange: (filter: string) => void
  tracedId?: string
}) {
  const setSelected = onSelect
  const setFilter = onFilterChange
  const queryClient = useQueryClient()
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'lastModified', dir: -1 })
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const now = useNow(15000)

  const blobsQuery = useQuery({ queryKey: ['blob', 'blobs', container], queryFn: () => blobApi.blobs(container) })

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['blob', 'blobs', container] })
    void queryClient.invalidateQueries({ queryKey: ['blob', 'containers'] })
  }

  const upload = useMutation({
    mutationFn: (files: File[]) => blobApi.upload(container, files),
    onSuccess: ({ uploaded }) => {
      toast.success(`Uploaded ${uploaded.length} file${uploaded.length === 1 ? '' : 's'} to ${container}`, {
        description: uploaded.slice(0, 3).join(', ') + (uploaded.length > 3 ? '…' : ''),
      })
      if (uploaded.length === 1) setSelected(uploaded[0])
      refreshAll()
    },
    onError: (error) => toast.error(error.message),
  })

  const startUpload = (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!files.length) return
    if (files.length > 20) {
      toast.error('Upload at most 20 files at a time')
      return
    }
    upload.mutate(files)
  }

  const onDrag = (event: DragEvent, kind: 'enter' | 'leave' | 'over' | 'drop') => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    if (kind === 'enter') dragDepth.current += 1
    if (kind === 'leave') dragDepth.current -= 1
    if (kind === 'drop') {
      dragDepth.current = 0
      startUpload(event.dataTransfer.files)
    }
    setDragging(dragDepth.current > 0)
  }

  const blobs = useMemo(() => blobsQuery.data ?? [], [blobsQuery.data])
  const visible = useMemo(() => {
    const query = filter.trim().toLowerCase()
    const rows = query ? blobs.filter((blob) => blob.name.toLowerCase().includes(query)) : [...blobs]
    return rows.sort((a, b) => {
      const left = a[sort.key] ?? ''
      const right = b[sort.key] ?? ''
      return (left < right ? -1 : left > right ? 1 : 0) * sort.dir
    })
  }, [blobs, filter, sort])
  const totalSize = blobs.reduce((sum, blob) => sum + blob.size, 0)
  const selectedBlob = blobs.find((blob) => blob.name === selected)

  return (
    <>
      <section
        className="relative flex min-w-0 flex-1 flex-col bg-base"
        onDragEnter={(event) => onDrag(event, 'enter')}
        onDragLeave={(event) => onDrag(event, 'leave')}
        onDragOver={(event) => onDrag(event, 'over')}
        onDrop={(event) => onDrag(event, 'drop')}
      >
        <header className="border-b border-line px-5 pb-3 pt-4">
          <div className="font-mono text-[11px] text-faint">devstoreaccount1 /</div>
          <div className="mt-0.5 flex items-center gap-2">
            <h1 className="truncate font-mono text-lg font-medium" title={container}>{container}</h1>
            <Pill>{blobs.length} blobs</Pill>
            <Pill>{formatBytes(totalSize)}</Pill>
          </div>
        </header>

        <div className="flex items-center gap-2 border-b border-line px-5 py-2">
          <div className="relative w-[300px]">
            <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
            <input value={filter} onChange={(event) => setFilter(event.target.value)} onKeyDown={(event) => event.key === 'Escape' && setFilter('')} placeholder="Filter by name or prefix" className="input pl-7 pr-7" spellCheck={false} />
            {filter && (
              <button className="icon-btn absolute right-0.5 top-1/2 h-6 w-6 -translate-y-1/2" onClick={() => setFilter('')} aria-label="Clear filter">
                <X size={12} />
              </button>
            )}
          </div>
          <span className="font-mono text-[11px] text-faint">{filter ? `${visible.length} of ${blobs.length}` : `${blobs.length} total`}</span>
          {tracedId && filter === tracedId && (
            <Pill tone="act" title="Filter set by the global trace (header correlation input)">
              <Waypoints size={10} /> traced
            </Pill>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            <button className="icon-btn border border-line" onClick={refreshAll} title="Refresh" aria-label="Refresh blobs">
              <RefreshCw size={13} className={cx(blobsQuery.isFetching && 'animate-spin')} />
            </button>
            <input ref={fileInput} type="file" multiple hidden onChange={(event) => { startUpload(event.target.files); event.target.value = '' }} />
            <button className="btn btn-primary" onClick={() => fileInput.current?.click()} disabled={upload.isPending}>
              <Upload size={12} /> {upload.isPending ? 'Uploading…' : 'Upload'}
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {blobsQuery.isError ? (
            <div className="p-4"><ErrorBanner>{blobsQuery.error.message}</ErrorBanner></div>
          ) : blobsQuery.isPending ? (
            <div className="space-y-2 p-5">{[1, 2, 3, 4].map((row) => <div key={row} className="h-4 animate-pulse rounded bg-surface" />)}</div>
          ) : blobs.length === 0 ? (
            <button className="m-5 flex w-[calc(100%-40px)] flex-col items-center gap-2 rounded-md border border-dashed border-line-strong py-14 text-center transition-colors hover:border-act-line hover:bg-act-soft" onClick={() => fileInput.current?.click()}>
              <CloudUpload size={22} className="text-faint" />
              <span className="text-sm font-medium">Drop files here or click to upload</span>
              <span className="text-xs text-faint">Up to 20 files, 50 MB each</span>
            </button>
          ) : visible.length === 0 ? (
            <EmptyState icon={<Search size={18} />} title="No blob matches the filter" />
          ) : (
            <table className="w-full table-fixed text-xs">
              <thead className="sticky top-0 z-10 bg-base/95 backdrop-blur">
                <tr className="h-8 border-b border-line text-left">
                  <SortHeader label="Name" sortKey="name" sort={sort} onSort={setSort} className="w-[44%] pl-5" />
                  <SortHeader label="Size" sortKey="size" sort={sort} onSort={setSort} className="w-[12%] text-right" />
                  <SortHeader label="Modified" sortKey="lastModified" sort={sort} onSort={setSort} className="w-[20%] pl-4" />
                  <SortHeader label="Content-Type" sortKey="contentType" sort={sort} onSort={setSort} className="pr-5" />
                </tr>
              </thead>
              <tbody>
                {visible.map((blob) => {
                  const active = blob.name === selected
                  return (
                    <tr
                      key={blob.name}
                      tabIndex={0}
                      aria-selected={active}
                      onClick={() => setSelected(blob.name)}
                      onKeyDown={(event) => event.key === 'Enter' && setSelected(blob.name)}
                      className={cx('h-9 cursor-pointer border-b border-white/[0.05] outline-none transition-colors duration-100', active ? 'bg-act-soft' : 'hover:bg-surface focus-visible:bg-surface')}
                    >
                      <td className="relative pl-5">
                        {active && <span className="absolute inset-y-0 left-0 w-0.5 bg-act" />}
                        <span className="flex min-w-0 items-center gap-2">
                          <BlobIcon blob={blob} />
                          <span className="truncate font-mono text-[11px] text-fg" title={blob.name}>{blob.name}</span>
                        </span>
                      </td>
                      <td className="text-right font-mono text-[11px] tabular-nums text-muted">{formatBytes(blob.size)}</td>
                      <td className="truncate pl-4 font-mono text-[11px] text-muted" title={formatDateTime(blob.lastModified)}>{formatRelative(blob.lastModified, now)}</td>
                      <td className="truncate pr-5 font-mono text-[11px] text-faint" title={blob.contentType}>{blob.contentType ?? '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        {dragging && (
          <div className="pointer-events-none absolute inset-2 z-20 grid animate-fade-in place-items-center rounded-lg border-2 border-dashed border-act bg-act-soft backdrop-blur-[1px]">
            <div className="flex flex-col items-center gap-2 text-[#BFDBFE]">
              <CloudUpload size={28} />
              <span className="text-sm font-medium">Drop to upload to {container}</span>
            </div>
          </div>
        )}
      </section>

      <BlobPreview container={container} blob={selectedBlob} onDeleted={() => { setSelected(null); refreshAll() }} />
    </>
  )
}

function SortHeader({ label, sortKey, sort, onSort, className }: { label: string; sortKey: SortKey; sort: { key: SortKey; dir: 1 | -1 }; onSort: (sort: { key: SortKey; dir: 1 | -1 }) => void; className?: string }) {
  const active = sort.key === sortKey
  return (
    <th className={cx('font-normal', className)} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button
        className={cx('label inline-flex items-center gap-1 hover:text-muted', active && 'text-muted')}
        onClick={() => onSort({ key: sortKey, dir: active ? (sort.dir === 1 ? -1 : 1) : sortKey === 'name' ? 1 : -1 })}
      >
        {label}
        {active && (sort.dir === 1 ? <ArrowUp size={10} /> : <ArrowDown size={10} />)}
      </button>
    </th>
  )
}

function BlobPreview({ container, blob, onDeleted }: { container: string; blob?: BlobSummary; onDeleted: () => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false)
  const kind = blob ? previewKind(blob) : 'none'
  const textual = kind === 'json' || kind === 'text'
  const tooLarge = !!blob && textual && blob.size > TEXT_PREVIEW_LIMIT

  const content = useQuery({
    queryKey: ['blob', 'content', container, blob?.name, blob?.lastModified],
    queryFn: async () => {
      const response = await fetch(blobApi.contentUrl(container, blob!.name))
      if (!response.ok) throw new Error(`Unable to read blob (${response.status})`)
      return response.text()
    },
    enabled: !!blob && textual && !tooLarge,
  })

  const remove = useMutation({
    mutationFn: () => blobApi.remove(container, blob!.name),
    onSuccess: () => {
      toast.success(`Deleted ${blob!.name}`)
      setConfirmDelete(false)
      onDeleted()
    },
    onError: (error) => toast.error(error.message),
  })

  const copyUrl = async () => {
    try {
      const { url, expiresOn } = await blobApi.sasUrl(container, blob!.name)
      await copyText(url, `Read-only URL copied (expires ${new Date(expiresOn).toLocaleTimeString()})`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to create URL')
    }
  }

  if (!blob) {
    return (
      <aside className="flex w-[420px] shrink-0 flex-col border-l border-line bg-surface">
        <EmptyState icon={<FileText size={18} />} title="Select a blob">
          JSON is formatted, text and images render inline. Drop files anywhere on the list to upload.
        </EmptyState>
      </aside>
    )
  }

  const formatted = (() => {
    if (kind !== 'json' || content.data === undefined) return content.data
    try {
      return JSON.stringify(JSON.parse(content.data), null, 2)
    } catch {
      return content.data
    }
  })()

  return (
    <aside className="flex w-[420px] shrink-0 animate-slide-in flex-col border-l border-line bg-surface">
      <header className="flex h-12 items-center gap-2 border-b border-line px-4">
        <BlobIcon blob={blob} />
        <div className="min-w-0 flex-1">
          <div className="label">Preview</div>
          <div className="truncate font-mono text-xs" title={blob.name}>{blob.name}</div>
        </div>
        <button className="icon-btn" onClick={() => void copyText(blob.name, 'Blob name copied')} title="Copy name" aria-label="Copy blob name">
          <Copy size={13} />
        </button>
      </header>

      <dl className="grid grid-cols-[96px_1fr] gap-x-3 gap-y-1.5 border-b border-line px-4 py-3 text-xs">
        <dt className="text-faint">Size</dt>
        <dd className="font-mono text-[11px]">{formatBytes(blob.size)} <span className="text-ghost">({blob.size.toLocaleString()} B)</span></dd>
        <dt className="text-faint">Modified</dt>
        <dd className="font-mono text-[11px]">{formatDateTime(blob.lastModified)}</dd>
        <dt className="text-faint">Content-Type</dt>
        <dd className="truncate font-mono text-[11px]">{blob.contentType ?? '—'}</dd>
      </dl>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {kind === 'image' ? (
          <div className="grid place-items-center rounded border border-line bg-[repeating-conic-gradient(#11151C_0%_25%,#0C0F14_0%_50%)] bg-[length:16px_16px] p-3">
            <img src={blobApi.contentUrl(container, blob.name)} alt={blob.name} className="max-h-[60vh] max-w-full object-contain" />
          </div>
        ) : tooLarge ? (
          <EmptyState icon={<FileText size={18} />} title="Too large to preview">Text previews are limited to {formatBytes(TEXT_PREVIEW_LIMIT)}. Download it instead.</EmptyState>
        ) : textual ? (
          content.isError ? (
            <ErrorBanner>{content.error.message}</ErrorBanner>
          ) : content.isPending ? (
            <div className="h-40 animate-pulse rounded bg-raised" />
          ) : (
            <div className="h-full min-h-[240px] overflow-hidden rounded border border-line">
              <Editor
                height="100%"
                language={kind === 'json' ? 'json' : 'plaintext'}
                value={formatted}
                theme="buswatch"
                beforeMount={defineMonacoTheme}
                options={{ ...monacoBaseOptions, readOnly: true, domReadOnly: true, lineNumbers: 'on', wordWrap: kind === 'text' ? 'on' : 'off' }}
              />
            </div>
          )
        ) : (
          <EmptyState icon={<File size={18} />} title="No inline preview">This content type can’t be previewed. Download it to inspect.</EmptyState>
        )}
      </div>

      <footer className="grid grid-cols-3 gap-2 border-t border-line p-3">
        <a className="btn" href={blobApi.contentUrl(container, blob.name, true)} download={blob.name.split('/').pop()}>
          <Download size={12} /> Download
        </a>
        <button className="btn" onClick={() => void copyUrl()} title="Copy a read-only SAS URL valid for 1 hour">
          <Link size={12} /> Copy URL
        </button>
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
          <span className="break-all font-mono text-fg">{container}/{blob.name}</span> will be permanently removed from Azurite.
        </p>
      </ConfirmDialog>
    </aside>
  )
}
