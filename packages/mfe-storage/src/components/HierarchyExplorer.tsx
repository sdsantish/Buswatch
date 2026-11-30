import { useMemo, useRef, useState, type DragEvent } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronRight, CloudUpload, File, FileImage, FileJson, FileSpreadsheet, FileText, Folder, Globe, Lock, RefreshCw, Search, Trash2, Upload, Waypoints, X } from 'lucide-react'
import { formatBytes, formatDateTime, formatRelative, toast, useNow } from '@buswatch/shared-sdk'
import { ConfirmDialog, EmptyState, ErrorBanner, Pill, cx } from '@buswatch/shared-sdk/ui'
import { azuriteService, blobKind, matchesKind, type BlobKind, type BlobSummary, type KindFilter } from '../services/azuriteService'
import type { UploadJob } from '../hooks/useUploader'

type SortKey = 'name' | 'size' | 'lastModified' | 'contentType'

const KIND_FILTERS: Array<{ id: KindFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'json', label: 'JSON' },
  { id: 'text', label: 'CSV/Text' },
  { id: 'image', label: 'Images' },
  { id: 'other', label: 'Binary/Other' },
]

export function KindIcon({ kind, size = 13 }: { kind: BlobKind; size?: number }) {
  const className = 'shrink-0 text-faint'
  if (kind === 'image') return <FileImage size={size} className={className} />
  if (kind === 'json') return <FileJson size={size} className={className} />
  if (kind === 'csv') return <FileSpreadsheet size={size} className={className} />
  if (kind === 'text') return <FileText size={size} className={className} />
  return <File size={size} className={className} />
}

export function HierarchyExplorer({
  container,
  prefix,
  onNavigate,
  selectedBlob,
  onSelectBlob,
  filter,
  onFilterChange,
  tracedId,
  jobs,
  onUpload,
  onShowUploader,
}: {
  container: string
  prefix: string
  onNavigate: (prefix: string) => void
  selectedBlob: string | null
  onSelectBlob: (name: string | null) => void
  filter: string
  onFilterChange: (filter: string) => void
  tracedId?: string
  jobs: UploadJob[]
  onUpload: (files: File[], prefix: string) => void
  onShowUploader: () => void
}) {
  const queryClient = useQueryClient()
  const now = useNow(15_000)
  const [kind, setKind] = useState<KindFilter>('all')
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [confirmBulk, setConfirmBulk] = useState(false)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)

  const info = useQuery({ queryKey: ['blob', 'container', container], queryFn: () => azuriteService.containerInfo(container) })
  const level = useInfiniteQuery({
    queryKey: ['blob', 'list', container, prefix],
    queryFn: ({ pageParam }) => azuriteService.list(container, prefix, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.continuationToken,
  })

  const folders = useMemo(() => [...new Set(level.data?.pages.flatMap((page) => page.folders) ?? [])], [level.data])
  const blobs = useMemo(() => level.data?.pages.flatMap((page) => page.blobs) ?? [], [level.data])

  const visibleFolders = useMemo(() => {
    const query = filter.trim().toLowerCase()
    return kind === 'all' ? folders.filter((folder) => !query || folder.toLowerCase().includes(query)) : []
  }, [folders, filter, kind])
  const visibleBlobs = useMemo(() => {
    const query = filter.trim().toLowerCase()
    return blobs
      .filter((blob) => (!query || blob.name.toLowerCase().includes(query)) && matchesKind(blobKind(blob.name, blob.contentType), kind))
      .sort((a, b) => {
        const left = a[sort.key] ?? ''
        const right = b[sort.key] ?? ''
        return (left < right ? -1 : left > right ? 1 : 0) * sort.dir
      })
  }, [blobs, filter, kind, sort])

  const totalSize = blobs.reduce((sum, blob) => sum + blob.size, 0)
  const latest = blobs.reduce<string | undefined>((max, blob) => (blob.lastModified && (!max || blob.lastModified > max) ? blob.lastModified : max), undefined)
  const more = level.hasNextPage
  const segments = prefix.split('/').filter(Boolean)

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['blob', 'list', container] })
    void queryClient.invalidateQueries({ queryKey: ['blob', 'container', container] })
  }

  const bulkDelete = useMutation({
    mutationFn: () => azuriteService.deleteBlobs(container, [...checked]),
    onSuccess: ({ deleted, failed }) => {
      if (deleted.length) toast.success(`Deleted ${deleted.length} blob${deleted.length === 1 ? '' : 's'}`)
      if (failed.length) toast.error(`${failed.length} could not be deleted`, { description: failed.slice(0, 2).map((item) => `${item.name}: ${item.error.split('\n')[0]}`).join(' · ') })
      if (selectedBlob && deleted.includes(selectedBlob)) onSelectBlob(null)
      setChecked(new Set())
      setConfirmBulk(false)
      refresh()
      void queryClient.invalidateQueries({ queryKey: ['blob', 'containers'] })
    },
    onError: (error) => toast.error(error.message),
  })

  const onDrag = (event: DragEvent, phase: 'enter' | 'leave' | 'over' | 'drop') => {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    if (phase === 'enter') dragDepth.current += 1
    if (phase === 'leave') dragDepth.current -= 1
    if (phase === 'drop') {
      dragDepth.current = 0
      onUpload(Array.from(event.dataTransfer.files), prefix)
    }
    setDragging(dragDepth.current > 0)
  }

  const allChecked = visibleBlobs.length > 0 && visibleBlobs.every((blob) => checked.has(blob.name))
  const toggleAll = () =>
    setChecked((previous) => {
      const next = new Set(previous)
      if (allChecked) visibleBlobs.forEach((blob) => next.delete(blob.name))
      else visibleBlobs.forEach((blob) => next.add(blob.name))
      return next
    })
  const toggle = (name: string) =>
    setChecked((previous) => {
      const next = new Set(previous)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })

  const activeJobs = jobs.filter((job) => job.container === container)

  return (
    <section
      className="relative flex min-w-0 flex-1 flex-col bg-base"
      onDragEnter={(event) => onDrag(event, 'enter')}
      onDragLeave={(event) => onDrag(event, 'leave')}
      onDragOver={(event) => onDrag(event, 'over')}
      onDrop={(event) => onDrag(event, 'drop')}
    >
      <header className="border-b border-line px-5 pb-3 pt-4">
        <nav aria-label="Virtual folders" className="flex min-w-0 flex-wrap items-center gap-0.5 font-mono text-[13px]">
          <button className={cx('rounded px-1 hover:bg-raised', segments.length ? 'text-muted' : 'font-medium text-fg')} onClick={() => onNavigate('')}>
            {container}
          </button>
          {segments.map((segment, index) => {
            const target = `${segments.slice(0, index + 1).join('/')}/`
            return (
              <span key={target} className="flex items-center gap-0.5">
                <ChevronRight size={12} className="text-ghost" />
                <button className={cx('rounded px-1 hover:bg-raised', index === segments.length - 1 ? 'font-medium text-fg' : 'text-muted')} onClick={() => onNavigate(target)}>
                  {segment}
                </button>
              </span>
            )
          })}
          <span className="ml-0.5 text-ghost">/</span>
        </nav>

        <div className="mt-3 grid grid-cols-4 gap-2">
          <Kpi label="Blobs (this level)" value={`${blobs.length}${more ? '+' : ''}`} sub={`${folders.length} folder${folders.length === 1 ? '' : 's'}`} />
          <Kpi label="Total size" value={formatBytes(totalSize)} sub={more ? 'loaded pages only' : 'this level'} />
          <Kpi label="Latest upload" value={formatRelative(latest, now)} sub={latest ? formatDateTime(latest) : 'no blobs here'} />
          <Kpi
            label="Public access"
            value={info.data ? (info.data.publicAccess === 'private' ? 'Private' : info.data.publicAccess === 'blob' ? 'Blob' : 'Container') : '—'}
            sub={info.data?.publicAccess === 'private' ? 'anonymous reads blocked' : info.data ? 'anonymous reads allowed' : ''}
            icon={info.data?.publicAccess === 'private' ? <Lock size={12} /> : info.data ? <Globe size={12} /> : undefined}
          />
        </div>
      </header>

      <div className="flex items-center gap-2 border-b border-line px-5 py-2">
        <div className="relative min-w-[160px] max-w-[280px] flex-1">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
          <input
            value={filter}
            onChange={(event) => onFilterChange(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && onFilterChange('')}
            placeholder="Filter by name or prefix"
            className="input pl-7 pr-7"
            spellCheck={false}
          />
          {filter && (
            <button className="icon-btn absolute right-0.5 top-1/2 h-6 w-6 -translate-y-1/2" onClick={() => onFilterChange('')} aria-label="Clear filter">
              <X size={12} />
            </button>
          )}
        </div>
        {tracedId && filter === tracedId && (
          <Pill tone="act" title="Filter set by the global trace">
            <Waypoints size={10} /> traced
          </Pill>
        )}
        <div className="flex shrink-0 rounded border border-line bg-base p-0.5" role="radiogroup" aria-label="Type filter">
          {KIND_FILTERS.map((option) => (
            <button
              key={option.id}
              role="radio"
              aria-checked={kind === option.id}
              onClick={() => setKind(option.id)}
              className={cx('h-6 whitespace-nowrap rounded-sm px-2 text-[11px] transition-colors', kind === option.id ? 'bg-raised text-fg' : 'text-faint hover:text-muted')}
            >
              {option.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {checked.size > 0 && (
            <button className="btn btn-danger" onClick={() => setConfirmBulk(true)}>
              <Trash2 size={12} /> Delete {checked.size}
            </button>
          )}
          <button className="icon-btn border border-line" onClick={refresh} title="Refresh" aria-label="Refresh">
            <RefreshCw size={13} className={cx(level.isFetching && 'animate-spin')} />
          </button>
          <button className="btn btn-primary" onClick={onShowUploader}>
            <Upload size={12} /> Upload files
          </button>
        </div>
      </div>

      {activeJobs.length > 0 && (
        <div className="space-y-1 border-b border-line px-5 py-2">
          {activeJobs.map((job) => (
            <div key={job.id} className="flex items-center gap-2 text-[11px]">
              <span className="w-40 truncate font-mono text-muted" title={job.label}>{job.label}</span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-raised">
                <div
                  className={cx('h-full rounded-full transition-[width] duration-200', job.status === 'failed' ? 'bg-danger' : job.status === 'done' ? 'bg-ok' : 'bg-act')}
                  style={{ width: `${job.total ? Math.round((job.sent / job.total) * 100) : 100}%` }}
                />
              </div>
              <span className="w-28 text-right font-mono tabular-nums text-faint">
                {job.status === 'failed' ? 'failed' : `${formatBytes(job.sent)} / ${formatBytes(job.total)}`}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {level.isError ? (
          <div className="p-4"><ErrorBanner>{level.error.message}</ErrorBanner></div>
        ) : level.isPending ? (
          <div className="space-y-2 p-5">{[1, 2, 3, 4].map((row) => <div key={row} className="h-4 animate-pulse rounded bg-surface" />)}</div>
        ) : folders.length === 0 && blobs.length === 0 ? (
          <button
            className="m-5 flex w-[calc(100%-40px)] flex-col items-center gap-2 rounded-md border border-dashed border-line-strong py-14 text-center transition-colors hover:border-act-line hover:bg-act-soft"
            onClick={onShowUploader}
          >
            <CloudUpload size={22} className="text-faint" />
            <span className="text-sm font-medium">{prefix ? `“${prefix}” is empty` : 'This container is empty'}</span>
            <span className="text-xs text-faint">Drop files here or create a text/JSON blob</span>
          </button>
        ) : visibleFolders.length === 0 && visibleBlobs.length === 0 ? (
          <EmptyState icon={<Search size={18} />} title="Nothing matches the filters">
            Filters apply to the {blobs.length} blobs loaded at this level.
          </EmptyState>
        ) : (
          <table className="w-full table-fixed text-xs">
            <thead className="sticky top-0 z-10 bg-base/95 backdrop-blur">
              <tr className="h-8 border-b border-line text-left">
                <th className="w-10 pl-5">
                  <input type="checkbox" checked={allChecked} onChange={toggleAll} aria-label="Select all visible blobs" className="accent-[#3B82F6]" />
                </th>
                <SortHeader label="Name" sortKey="name" sort={sort} onSort={setSort} />
                <SortHeader label="Size" sortKey="size" sort={sort} onSort={setSort} className="w-[90px] text-right" />
                <SortHeader label="Last modified" sortKey="lastModified" sort={sort} onSort={setSort} className="w-[130px] pl-4" />
                <SortHeader label="Content-Type" sortKey="contentType" sort={sort} onSort={setSort} className="w-[22%] pr-5" />
              </tr>
            </thead>
            <tbody>
              {visibleFolders.map((folder) => (
                <tr key={folder} className="h-9 cursor-pointer border-b border-white/[0.05] hover:bg-surface" onClick={() => onNavigate(folder)}>
                  <td className="pl-5" />
                  <td>
                    <span className="flex min-w-0 items-center gap-2">
                      <Folder size={13} className="shrink-0 text-warn" />
                      <span className="truncate font-mono text-[11px] text-fg" title={folder}>{folder.slice(prefix.length)}</span>
                    </span>
                  </td>
                  <td className="text-right text-ghost">—</td>
                  <td className="pl-4 text-ghost">folder</td>
                  <td className="pr-5" />
                </tr>
              ))}
              {visibleBlobs.map((blob) => (
                <BlobRow
                  key={blob.name}
                  blob={blob}
                  prefix={prefix}
                  now={now}
                  active={blob.name === selectedBlob}
                  checked={checked.has(blob.name)}
                  onToggle={() => toggle(blob.name)}
                  onSelect={() => onSelectBlob(blob.name)}
                />
              ))}
            </tbody>
          </table>
        )}
        {more && (
          <div className="flex justify-center py-3">
            <button className="btn" onClick={() => void level.fetchNextPage()} disabled={level.isFetchingNextPage}>
              {level.isFetchingNextPage ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-20 grid animate-fade-in place-items-center rounded-lg border-2 border-dashed border-act bg-act-soft backdrop-blur-[1px]">
          <div className="flex flex-col items-center gap-2 text-[#BFDBFE]">
            <CloudUpload size={28} />
            <span className="text-sm font-medium">
              Drop to upload to <span className="font-mono">{container}/{prefix}</span>
            </span>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmBulk}
        title={`Delete ${checked.size} blob${checked.size === 1 ? '' : 's'}?`}
        confirmLabel={`Delete ${checked.size}`}
        busy={bulkDelete.isPending}
        onCancel={() => setConfirmBulk(false)}
        onConfirm={() => bulkDelete.mutate()}
      >
        <ul className="max-h-40 space-y-0.5 overflow-y-auto font-mono text-[11px] text-fg">
          {[...checked].slice(0, 50).map((name) => <li key={name} className="truncate">{name}</li>)}
          {checked.size > 50 && <li className="text-faint">…and {checked.size - 50} more</li>}
        </ul>
        <p>They are permanently removed from Azurite.</p>
      </ConfirmDialog>
    </section>
  )
}

function BlobRow({
  blob,
  prefix,
  now,
  active,
  checked,
  onToggle,
  onSelect,
}: {
  blob: BlobSummary
  prefix: string
  now: number
  active: boolean
  checked: boolean
  onToggle: () => void
  onSelect: () => void
}) {
  return (
    <tr
      tabIndex={0}
      aria-selected={active}
      onClick={onSelect}
      onKeyDown={(event) => event.key === 'Enter' && onSelect()}
      className={cx('h-9 cursor-pointer border-b border-white/[0.05] outline-none transition-colors duration-100', active ? 'bg-act-soft' : 'hover:bg-surface focus-visible:bg-surface')}
    >
      <td className="relative pl-5" onClick={(event) => event.stopPropagation()}>
        {active && <span className="absolute inset-y-0 left-0 w-0.5 bg-act" />}
        <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Select ${blob.name}`} className="accent-[#3B82F6]" />
      </td>
      <td>
        <span className="flex min-w-0 items-center gap-2">
          <KindIcon kind={blobKind(blob.name, blob.contentType)} />
          <span className="truncate font-mono text-[11px] text-fg" title={blob.name}>{blob.name.slice(prefix.length)}</span>
        </span>
      </td>
      <td className="text-right font-mono text-[11px] tabular-nums text-muted">{formatBytes(blob.size)}</td>
      <td className="truncate pl-4 font-mono text-[11px] text-muted" title={formatDateTime(blob.lastModified)}>{formatRelative(blob.lastModified, now)}</td>
      <td className="truncate pr-5 font-mono text-[11px] text-faint" title={blob.contentType}>{blob.contentType ?? '—'}</td>
    </tr>
  )
}

function Kpi({ label, value, sub, icon }: { label: string; value: string; sub?: string; icon?: React.ReactNode }) {
  return (
    <div className="rounded-md border border-line bg-surface px-3 py-2">
      <div className="label">{label}</div>
      <div className="mt-1 flex items-center gap-1.5 font-mono text-lg font-medium tabular-nums leading-6 text-fg">
        {icon && <span className="text-faint">{icon}</span>}
        {value}
      </div>
      <div className="truncate font-mono text-[10px] text-faint">{sub || ' '}</div>
    </div>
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
