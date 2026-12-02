import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Archive, Globe, Link, Plus, RefreshCw, Search, Settings2, ShieldCheck, Trash2, X } from 'lucide-react'
import { copyText, toast } from '@buswatch/shared-sdk'
import { ConfirmDialog, ErrorBanner, Highlight, Pill, SpinUpButton, StatusDot, cx, SidePanel } from '@buswatch/shared-sdk/ui'
import { azuriteService, containerNameError, type ContainerSummary, type Health } from '../services/azuriteService'

export function ContainersPanel({
  containers,
  error,
  loading,
  fetching,
  health,
  selected,
  onSelect,
  onDeleted,
  onOpenSettings,
  proxyOpen,
  onOpenProxy,
}: {
  containers: ContainerSummary[]
  error?: string
  loading: boolean
  fetching: boolean
  health?: Health
  selected: string | null
  onSelect: (name: string) => void
  onDeleted: (name: string) => void
  onOpenSettings: () => void
  proxyOpen: boolean
  onOpenProxy: () => void
}) {
  const queryClient = useQueryClient()
  const searchRef = useRef<HTMLInputElement>(null)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [toDelete, setToDelete] = useState<ContainerSummary | null>(null)
  const query = search.trim().toLowerCase()
  const visible = containers.filter((container) => !query || container.name.includes(query))
  const connected = health?.status === 'up'

  // "/" enfoca el filtro cuando no se está escribiendo en otro campo.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable], .monaco-editor')
      if (event.key === '/' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const remove = useMutation({
    mutationFn: (name: string) => azuriteService.deleteContainer(name),
    onSuccess: (_result, name) => {
      toast.success(`Container ${name} deleted`)
      setToDelete(null)
      onDeleted(name)
      void queryClient.invalidateQueries({ queryKey: ['blob', 'containers'] })
    },
    onError: (failure) => toast.error(failure.message),
  })

  return (
    <SidePanel id="storage.ContainersPanel" side="left" defaultWidth={280} className="flex flex-col border-r border-line bg-surface">
      <div className="space-y-2 p-3">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2">
            <span className="label">Containers</span>
            <Pill>{containers.length}</Pill>
            <span
              className={cx(
                'flex items-center gap-1 rounded-full border px-1.5 text-[10px] leading-4',
                connected ? 'border-ok-line bg-ok-soft text-ok' : health ? 'border-danger-line bg-danger-soft text-[#FCA5A5]' : 'border-line text-faint',
              )}
              title={health ? `${health.detail} · ${health.endpoint ?? ''}` : 'Checking Azurite'}
            >
              <StatusDot status={health ? health.status : 'pending'} />
              {connected ? 'Connected' : health ? 'Disconnected' : 'Checking'}
            </span>
          </span>
          <span className="flex">
            <button
              className="icon-btn h-6 w-6"
              onClick={() => void queryClient.invalidateQueries({ queryKey: ['blob'] })}
              title="Reload containers and status"
              aria-label="Reload containers"
            >
              <RefreshCw size={13} className={cx(fetching && 'animate-spin')} />
            </button>
            <button className="icon-btn h-6 w-6" onClick={onOpenSettings} title="Azurite settings (applied without restart)" aria-label="Storage settings">
              <Settings2 size={13} />
            </button>
          </span>
        </div>
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-ghost" />
            <input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && (setSearch(''), event.currentTarget.blur())}
              placeholder="Filter containers"
              className="input pl-7 pr-7"
              spellCheck={false}
            />
            <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
              {search ? (
                <button className="icon-btn h-5 w-5" onClick={() => setSearch('')} aria-label="Clear filter">
                  <X size={12} />
                </button>
              ) : (
                <span className="kbd">/</span>
              )}
            </span>
          </div>
          <button className="btn" onClick={() => setCreating(true)} disabled={!connected} title="Create a container">
            <Plus size={12} /> Container
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {error ? (
          <div className="px-1"><ErrorBanner>{error}</ErrorBanner></div>
        ) : loading ? (
          <div className="space-y-1.5 px-2 pt-1">
            {[60, 48, 70].map((width) => <div key={width} className="h-4 animate-pulse rounded bg-raised" style={{ width: `${width}%` }} />)}
          </div>
        ) : visible.length === 0 ? (
          <p className="px-3 py-3 text-xs text-faint">{query ? `Nothing matches “${search}”.` : 'No containers yet.'}</p>
        ) : (
          visible.map((container) => {
            const active = container.name === selected
            return (
              <div
                key={container.name}
                className={cx('group relative flex h-7 items-center rounded transition-colors duration-100', active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg')}
              >
                {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
                <button onClick={() => onSelect(container.name)} title={container.name} className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-1.5 text-left">
                  <Archive size={13} className="shrink-0 text-faint" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                    <Highlight text={container.name} query={query} />
                  </span>
                  {container.publicAccess !== 'private' && (
                    <span title={`Public access: ${container.publicAccess}`} className="text-[#93C5FD]">
                      <Globe size={11} />
                    </span>
                  )}
                  <span>
                    <Pill tone={container.blobCount ? 'ok' : 'neutral'} quiet={container.blobCount === 0} title={`${container.blobCount}${container.blobCountCapped ? '+' : ''} blobs`}>
                      {container.blobCount}
                      {container.blobCountCapped ? '+' : ''}
                    </Pill>
                  </span>
                </button>
                <span className="flex shrink-0 items-center pr-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                  <button
                    className="icon-btn h-6 w-6"
                    onClick={async () => {
                      try {
                        const info = await azuriteService.containerInfo(container.name)
                        await copyText(info.url, 'Container URL copied')
                      } catch (failure) {
                        toast.error(failure instanceof Error ? failure.message : 'Unable to read the container URL')
                      }
                    }}
                    title="Copy container URL"
                    aria-label={`Copy URL of ${container.name}`}
                  >
                    <Link size={12} />
                  </button>
                  <button className="icon-btn h-6 w-6 hover:text-[#FCA5A5]" onClick={() => setToDelete(container)} title="Delete container" aria-label={`Delete ${container.name}`}>
                    <Trash2 size={12} />
                  </button>
                </span>
              </div>
            )
          })
        )}
      </div>

      <footer className="border-t border-line p-2">
        <button
          className={cx('btn btn-ghost h-8 w-full justify-start gap-2', proxyOpen && 'bg-raised text-fg')}
          onClick={onOpenProxy}
          title="HTTPS proxy that requires an Entra token and role assignments (Blob and Queue)"
        >
          <ShieldCheck size={13} className="text-ok" /> RBAC proxy
        </button>
      </footer>

      {health?.status === 'down' && (
        <footer className="border-t border-line p-3">
          <SpinUpButton
            service="storage"
            label="Spin Up Azurite"
            className="w-full"
            ensure={azuriteService.ensureUp}
            room="storage"
            onReady={() => void queryClient.invalidateQueries({ queryKey: ['blob'] })}
          />
        </footer>
      )}

      <NewContainerDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(name) => {
          setCreating(false)
          onSelect(name)
          void queryClient.invalidateQueries({ queryKey: ['blob', 'containers'] })
        }}
      />
      <ConfirmDialog
        open={!!toDelete}
        title={`Delete container ${toDelete?.name}?`}
        confirmLabel="Delete container"
        busy={remove.isPending}
        onCancel={() => setToDelete(null)}
        onConfirm={() => toDelete && remove.mutate(toDelete.name)}
      >
        <p>
          The container and its <strong className="text-fg">{toDelete?.blobCount}{toDelete?.blobCountCapped ? '+' : ''} blobs</strong> are permanently deleted from Azurite.
        </p>
      </ConfirmDialog>
    </SidePanel>
  )
}

function NewContainerDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (name: string) => void }) {
  const [name, setName] = useState('')
  const [access, setAccess] = useState<'private' | 'blob'>('private')
  const validation = containerNameError(name)
  const create = useMutation({
    mutationFn: () => azuriteService.createContainer(name, access),
    onSuccess: () => {
      toast.success(`Container ${name} created`, { description: access === 'blob' ? 'Public read access for blobs' : 'Private' })
      onCreated(name)
      setName('')
      setAccess('private')
    },
    onError: (failure) => toast.error(failure.message),
  })

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="New container"
        className="w-[420px] animate-pop-in rounded-md border border-line-strong bg-surface shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault()
          if (name && !validation) create.mutate()
        }}
      >
        <div className="border-b border-line px-4 py-3 text-sm font-semibold">New container</div>
        <div className="space-y-3 px-4 py-3">
          <label className="block">
            <span className="mb-1 block text-[11px] text-faint">Name</span>
            <input
              autoFocus
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="ct-my-domain"
              maxLength={63}
              className={cx('input font-mono', validation && 'border-danger-line')}
              spellCheck={false}
            />
            <span className={cx('mt-1 block text-[10px] leading-[14px]', validation ? 'text-[#FCA5A5]' : 'text-ghost')}>
              {validation ?? '3-63 lowercase letters, digits and single hyphens'}
            </span>
          </label>
          <fieldset>
            <legend className="mb-1 text-[11px] text-faint">Public access level</legend>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['private', 'Private', 'No anonymous access'],
                ['blob', 'Blob', 'Anonymous read of blobs (not listing)'],
              ] as const).map(([value, label, hint]) => (
                <label
                  key={value}
                  className={cx('cursor-pointer rounded border px-2.5 py-2 text-xs transition-colors', access === value ? 'border-act-line bg-act-soft text-fg' : 'border-line text-muted hover:border-line-strong')}
                >
                  <input type="radio" name="access" value={value} checked={access === value} onChange={() => setAccess(value)} className="sr-only" />
                  <span className="block font-medium">{label}</span>
                  <span className="block text-[10px] text-faint">{hint}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!name || !!validation || create.isPending}>
            {create.isPending ? 'Creating…' : 'Create container'}
          </button>
        </div>
      </form>
    </div>
  )
}
