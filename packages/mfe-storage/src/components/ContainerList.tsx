import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Archive, FolderPlus, X } from 'lucide-react'
import { toast } from '@buswatch/shared-sdk'
import { blobApi, type ContainerSummary } from '../api'
import { Highlight } from '@buswatch/shared-sdk/ui'
import { cx, ErrorBanner, Pill } from '@buswatch/shared-sdk/ui'

const CONTAINER_NAME = /^(?!.*--)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/

function nameError(name: string): string | undefined {
  if (!name) return undefined
  if (name !== name.toLowerCase()) return 'Lowercase only'
  if (name.length < 3 || name.length > 63) return '3 to 63 characters'
  if (!CONTAINER_NAME.test(name)) return 'Letters, digits and single hyphens; start and end with a letter or digit'
  return undefined
}

export function ContainerList({
  containers,
  error,
  loading,
  search,
  selected,
  onSelect,
}: {
  containers: ContainerSummary[]
  error?: string
  loading: boolean
  search: string
  selected: string | null
  onSelect: (name: string) => void
}) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<string | null>(null)
  const query = search.trim().toLowerCase()
  const visible = containers.filter((container) => !query || container.name.includes(query))
  const validation = nameError(draft ?? '')

  const create = useMutation({
    mutationFn: (name: string) => blobApi.createContainer(name),
    onSuccess: ({ name }) => {
      toast.success(`Container ${name} created`)
      setDraft(null)
      onSelect(name)
      void queryClient.invalidateQueries({ queryKey: ['blob', 'containers'] })
    },
    onError: (failure) => toast.error(failure.message),
  })

  return (
    <div className="pt-1">
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="label">Containers</span>
        <button className="btn btn-ghost h-6 px-1.5" onClick={() => setDraft(draft === null ? '' : null)}>
          <FolderPlus size={12} /> New
        </button>
      </div>

      {draft !== null && (
        <form
          className="mx-1 mb-2 rounded-md border border-line bg-base p-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (draft && !validation) create.mutate(draft)
          }}
        >
          <div className="flex items-center gap-1">
            <input
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => event.key === 'Escape' && setDraft(null)}
              placeholder="ct-my-domain"
              className={cx('input font-mono', validation && 'border-danger-line')}
              spellCheck={false}
              maxLength={63}
            />
            <button className="icon-btn" type="button" onClick={() => setDraft(null)} aria-label="Cancel">
              <X size={12} />
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className={cx('text-[10px] leading-[14px]', validation ? 'text-[#FCA5A5]' : 'text-ghost')}>
              {validation ?? 'Azure naming rules apply'}
            </span>
            <button className="btn btn-primary h-6" type="submit" disabled={!draft || !!validation || create.isPending}>
              {create.isPending ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      )}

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
            <button
              key={container.name}
              onClick={() => onSelect(container.name)}
              title={container.name}
              className={cx(
                'relative flex h-7 w-full items-center gap-1.5 rounded px-1.5 text-left transition-colors duration-100',
                active ? 'bg-act-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg',
              )}
            >
              {active && <span className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-act" />}
              <Archive size={13} className="shrink-0 text-faint" />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px]">
                <Highlight text={container.name} query={query} />
              </span>
              <Pill tone={container.blobCount ? 'ok' : 'neutral'} quiet={container.blobCount === 0} title={`${container.blobCount}${container.blobCountCapped ? '+' : ''} blobs`}>
                {container.blobCount}
                {container.blobCountCapped ? '+' : ''}
              </Pill>
            </button>
          )
        })
      )}
    </div>
  )
}
