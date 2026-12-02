import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ChevronRight, Folder as FolderIcon, FolderOpen, FolderPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { ConfirmDialog, Highlight, cx } from '@buswatch/shared-sdk/ui'
import { sandboxApi, type Folder, type HttpRequest, type Integration, type SandboxState } from '../api'

const METHOD_TINT: Record<string, string> = { GET: 'text-ok', POST: 'text-warn', PUT: 'text-[#93C5FD]', PATCH: 'text-[#C4B5FD]', DELETE: 'text-[#FCA5A5]' }
const DRAG_TYPE = 'application/x-buswatch-sandbox'

type Dragged = { kind: 'request' | 'folder'; id: string }

/**
 * The HTTP requests of an integration as a tree of folders (nested, collapsible, remembered) and requests.
 * Requests and folders move by drag and drop onto a folder or onto the "HTTP requests" header (root).
 */
export function RequestTree({
  integration,
  state,
  requests,
  query,
  selectedId,
  collapsed,
  onToggle,
  onSelect,
  onAddRequest,
  run,
}: {
  integration: Integration
  state: SandboxState
  /** The integration's requests that match the filter. */
  requests: HttpRequest[]
  query: string
  selectedId: string | null
  collapsed: string[]
  onToggle: (key: string) => void
  onSelect: (id: string) => void
  onAddRequest: (folderId: string | null) => void
  run: (task: () => Promise<SandboxState>, success?: string) => Promise<void>
}) {
  const folders = state.folders.filter((folder) => folder.integrationId === integration.id)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [creatingIn, setCreatingIn] = useState<string | null | undefined>(undefined)
  const [toDelete, setToDelete] = useState<Folder | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined)

  /** Folders that hold a matching request somewhere below (shown while filtering). */
  const hasMatch = (folderId: string): boolean => requests.some((request) => request.folderId === folderId) || folders.some((folder) => folder.parentId === folderId && hasMatch(folder.id))

  const move = (dragged: Dragged, folderId: string | null) => {
    if (dragged.kind === 'request') {
      const request = state.requests.find((item) => item.id === dragged.id)
      if (!request || (request.folderId ?? null) === folderId) return
      const { id, createdAt: _createdAt, ...input } = request
      void run(() => sandboxApi.updateRequest(id, { ...input, folderId }), `${request.name} moved`)
    } else {
      const folder = folders.find((item) => item.id === dragged.id)
      if (!folder || folder.parentId === folderId || folder.id === folderId) return
      void run(() => sandboxApi.updateFolder(folder.id, { integrationId: folder.integrationId, name: folder.name, parentId: folderId }), `${folder.name} moved`)
    }
  }

  const dropProps = (folderId: string | null) => ({
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes(DRAG_TYPE)) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'move'
      setDropTarget(folderId)
    },
    onDragLeave: () => setDropTarget((current) => (current === folderId ? undefined : current)),
    onDrop: (event: DragEvent) => {
      event.preventDefault()
      event.stopPropagation()
      setDropTarget(undefined)
      try {
        move(JSON.parse(event.dataTransfer.getData(DRAG_TYPE)) as Dragged, folderId)
      } catch {
        // Not something of this tree.
      }
    },
  })

  const dragProps = (dragged: Dragged) => ({
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.stopPropagation()
      event.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragged))
      event.dataTransfer.effectAllowed = 'move'
    },
    onDragEnd: () => setDropTarget(undefined),
  })

  const renderRequest = (request: HttpRequest, depth: number) => (
    <button
      key={request.id}
      {...dragProps({ kind: 'request', id: request.id })}
      onClick={() => onSelect(request.id)}
      className={cx('flex w-full min-w-0 items-center gap-1.5 rounded py-1.5 pr-1.5 text-left', selectedId === request.id ? 'bg-act-soft' : 'hover:bg-raised')}
      style={{ paddingLeft: 6 + depth * 14 }}
      title={`${request.method} ${request.url}${request.description ? `
${request.description}` : ''}`}
    >
      <span className={cx('w-11 shrink-0 font-mono text-[10px] font-semibold', METHOD_TINT[request.method] ?? 'text-muted')}>{request.method}</span>
      <span className="min-w-0 flex-1 truncate text-[11px] text-fg">
        <Highlight text={request.name} query={query} />
      </span>
    </button>
  )

  const renderLevel = (parentId: string | null, depth: number): ReactNode => {
    const children = folders.filter((folder) => folder.parentId === parentId).sort((a, b) => a.name.localeCompare(b.name))
    const own = requests.filter((request) => (request.folderId ?? null) === parentId)
    return (
      <>
        {creatingIn === parentId && (
          <NameInput
            depth={depth}
            placeholder="Folder name"
            onCancel={() => setCreatingIn(undefined)}
            onSubmit={(name) => {
              setCreatingIn(undefined)
              void run(() => sandboxApi.createFolder({ integrationId: integration.id, name, parentId }), `Folder ${name} created`)
            }}
          />
        )}
        {children.map((folder) => {
          if (query && !hasMatch(folder.id) && !folder.name.toLowerCase().includes(query)) return null
          const key = `folder:${folder.id}`
          const open = Boolean(query) || !collapsed.includes(key)
          const count = state.requests.filter((request) => request.folderId === folder.id).length
          return (
            <div key={folder.id}>
              {renaming === folder.id ? (
                <NameInput
                  depth={depth}
                  initial={folder.name}
                  placeholder="Folder name"
                  onCancel={() => setRenaming(null)}
                  onSubmit={(name) => {
                    setRenaming(null)
                    if (name !== folder.name) void run(() => sandboxApi.updateFolder(folder.id, { integrationId: folder.integrationId, name, parentId: folder.parentId }), `Renamed to ${name}`)
                  }}
                />
              ) : (
                <div
                  {...dragProps({ kind: 'folder', id: folder.id })}
                  {...dropProps(folder.id)}
                  className={cx('group flex items-center gap-1 rounded py-1 pr-1', dropTarget === folder.id ? 'bg-act-soft ring-1 ring-act-line' : 'hover:bg-raised')}
                  style={{ paddingLeft: 4 + depth * 14 }}
                >
                  <button className="flex min-w-0 flex-1 items-center gap-1 text-left" onClick={() => onToggle(key)} aria-expanded={open}>
                    <ChevronRight size={11} className={cx('shrink-0 text-faint transition-transform duration-150', open && 'rotate-90')} />
                    {open ? <FolderOpen size={12} className="shrink-0 text-warn" /> : <FolderIcon size={12} className="shrink-0 text-warn" />}
                    <span className="min-w-0 flex-1 truncate text-[11px] text-fg">
                      <Highlight text={folder.name} query={query} />
                    </span>
                    {!open && count > 0 && <span className="font-mono text-[10px] text-faint">{count}</span>}
                  </button>
                  <span className="flex items-center opacity-0 focus-within:opacity-100 group-hover:opacity-100">
                    <IconAction title="New request here" onClick={() => onAddRequest(folder.id)}>
                      <Plus size={11} />
                    </IconAction>
                    <IconAction title="New subfolder" onClick={() => (setCreatingIn(folder.id), collapsed.includes(key) && onToggle(key))}>
                      <FolderPlus size={11} />
                    </IconAction>
                    <IconAction title="Rename" onClick={() => setRenaming(folder.id)}>
                      <Pencil size={11} />
                    </IconAction>
                    <IconAction title="Delete folder" onClick={() => setToDelete(folder)}>
                      <Trash2 size={11} />
                    </IconAction>
                  </span>
                </div>
              )}
              {open && renderLevel(folder.id, depth + 1)}
            </div>
          )
        })}
        {own.map((request) => renderRequest(request, depth))}
      </>
    )
  }

  return (
    <>
      <div {...dropProps(null)} className={cx('flex items-center justify-between rounded px-1 pt-2', dropTarget === null && 'bg-act-soft ring-1 ring-act-line')}>
        <span className="text-[10px] uppercase tracking-wide text-ghost" title="Drop a request or folder here to move it to the root">
          HTTP requests
        </span>
        <span className="flex items-center gap-2">
          <button className="text-[10px] text-faint hover:text-fg" onClick={() => setCreatingIn(null)}>
            + folder
          </button>
          <button className="text-[10px] text-faint hover:text-fg" onClick={() => onAddRequest(null)}>
            + request
          </button>
        </span>
      </div>
      {renderLevel(null, 0)}
      {folders.length > 0 && !query && <p className="px-1.5 pt-1 text-[10px] text-ghost">Drag requests or folders onto a folder, or onto "HTTP requests" for the root.</p>}
      <ConfirmDialog
        open={toDelete !== null}
        title="Delete folder"
        confirmLabel="Delete folder"
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const target = toDelete
          setToDelete(null)
          if (target) void run(() => sandboxApi.deleteFolder(target.id), `Folder ${target.name} deleted`)
        }}
      >
        Delete the folder <span className="text-fg">{toDelete?.name}</span>? Its requests and subfolders are kept: they move up to {toDelete?.parentId ? 'the parent folder' : 'the root'}.
      </ConfirmDialog>
    </>
  )
}

function IconAction({ title, onClick, children }: { title: string; onClick: () => void; children: ReactNode }) {
  return (
    <button className="icon-btn h-5 w-5" onClick={onClick} title={title} aria-label={title}>
      {children}
    </button>
  )
}

function NameInput({ depth, initial = '', placeholder, onSubmit, onCancel }: { depth: number; initial?: string; placeholder: string; onSubmit: (name: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial)
  const done = useRef(false)
  // Enter submits and the blur that follows must not submit again.
  const submit = () => {
    if (done.current) return
    done.current = true
    if (value.trim()) onSubmit(value.trim())
    else onCancel()
  }
  return (
    <div className="py-0.5 pr-1" style={{ paddingLeft: 4 + depth * 14 }}>
      <input
        className="input h-6 text-[11px]"
        value={value}
        placeholder={placeholder}
        maxLength={80}
        autoFocus
        onChange={(event) => setValue(event.target.value)}
        onBlur={submit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') submit()
          if (event.key === 'Escape') {
            done.current = true
            onCancel()
          }
        }}
        aria-label={placeholder}
      />
    </div>
  )
}
