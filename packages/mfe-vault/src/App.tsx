import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  getBus,
  readStored,
  toast,
  useBreadcrumb,
  useRealtimeEvent,
  useRealtimeStatus,
  useRemoteParams,
  useRoom,
  writeStored,
  type BuswatchRemoteProps,
} from '@buswatch/shared-sdk'
import { ErrorBanner, SettingsDialog, SidePanel } from '@buswatch/shared-sdk/ui'
import { DEFAULT_LABEL, STATE_KEY, effectiveItems, vaultApi, type VaultItem, type VaultView } from './api'
import { ItemsTable, type ItemsTab } from './components/ItemsTable'
import { LabelsPanel, type StateFilter } from './components/LabelsPanel'
import { Editor, QuickExport } from './components/Workbench'
import './index.css'

export default function App(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  const connected = useRealtimeStatus()
  const [view, setView] = useState<VaultView>()
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)
  const [query, setQuery] = useState('')
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [settingsOpen, setSettingsOpen] = useState(false)

  const label = params.label && view?.labels.includes(params.label) ? params.label : DEFAULT_LABEL
  const tab: ItemsTab = params.tab === 'flags' ? 'flags' : 'secrets'
  const selectedId = params.item ?? null

  useRoom('vault')

  const applyView = useCallback((next: VaultView) => {
    setView(next)
    setError(null)
    setRevision((value) => value + 1)
    writeStored(STATE_KEY, { labels: next.labels, items: next.items })
  }, [])

  const load = useCallback(() => {
    vaultApi
      .items()
      .then(applyView)
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [applyView])

  useEffect(() => {
    if (connected || !view) load()
    // Recarga al (re)conectar: pudo cambiar mientras tanto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected])

  useRealtimeEvent('vault:changed', () => load())
  useRealtimeEvent('config:reloaded', (event) => event.module === 'vault' && load())

  useEffect(
    () =>
      getBus().on('workspace:imported', ({ keys }) => {
        if (!keys.includes(STATE_KEY)) return
        const imported = readStored<{ labels: string[]; items: VaultItem[] } | null>(STATE_KEY, null)
        if (!imported) return
        vaultApi
          .importState(imported)
          .then((next) => {
            applyView(next)
            toast.success('Vault imported', { description: `${next.items.length} item(s) in ${next.labels.length} label(s)` })
          })
          .catch((failure: unknown) => toast.error('Could not import the vault', { description: failure instanceof Error ? failure.message : String(failure) }))
      }),
    [applyView],
  )

  const go = (next: Partial<Record<'label' | 'tab' | 'item', string | null>>, replace = true) => {
    const merged: Record<string, string> = { label, tab, ...(selectedId ? { item: selectedId } : {}) }
    for (const [key, value] of Object.entries(next)) {
      if (value === null || value === undefined) delete merged[key]
      else merged[key] = value
    }
    if (merged.label === DEFAULT_LABEL) delete merged.label
    if (merged.tab === 'secrets') delete merged.tab
    props.navigate(merged, { replace })
  }

  const all = useMemo(() => (view ? effectiveItems(view, label) : []), [view, label])
  const q = query.trim().toLowerCase()
  const rows = all
    .filter((item) => (tab === 'secrets' ? item.kind === 'secret' : item.kind === 'flag'))
    .filter((item) => stateFilter === 'all' || (stateFilter === 'enabled' ? item.enabled : !item.enabled))
    .filter((item) => !q || item.key.toLowerCase().includes(q) || item.description?.toLowerCase().includes(q))
  const counts = { secrets: all.filter((item) => item.kind === 'secret').length, flags: all.filter((item) => item.kind === 'flag').length }
  const selected = all.find((item) => item.id === selectedId) ?? null

  useBreadcrumb('vault', [label, tab === 'secrets' ? 'Secrets' : 'Feature flags', selected?.key])

  return (
    <div className="flex h-full min-h-0 w-full">
      <LabelsPanel view={view} label={label} onLabel={(next) => go({ label: next, item: null }, false)} onChange={applyView} stateFilter={stateFilter} onStateFilter={setStateFilter} onOpenSettings={() => setSettingsOpen(true)} />
      <ItemsTable
        tab={tab}
        onTab={(next) => go({ tab: next, item: null })}
        rows={rows}
        counts={counts}
        query={query}
        onQuery={setQuery}
        selectedId={selectedId}
        onSelect={(item) => go({ item: item.id })}
        onNew={() => go({ item: null })}
        onChange={applyView}
      />
      <SidePanel id="vault.main" side="right" defaultWidth={380} className="flex flex-col overflow-y-auto bg-surface">
        {error && (
          <div className="p-3">
            <ErrorBanner>{error}</ErrorBanner>
          </div>
        )}
        <Editor
          item={selected}
          kind={tab === 'secrets' ? 'secret' : 'flag'}
          label={label}
          labels={view?.labels ?? [DEFAULT_LABEL]}
          onSaved={(next, saved) => {
            applyView(next)
            const created = next.items.find((item) => item.kind === saved.kind && item.key === saved.key && item.label === saved.label)
            // Si se guardó en otro label (y no se ve heredado aquí), se cambia a ese label.
            const visibleHere = saved.label === label || (saved.label === DEFAULT_LABEL && next.inheritDefaultLabel)
            go({ item: created?.id ?? null, ...(visibleHere ? {} : { label: saved.label }) })
          }}
          onDeleted={(next) => {
            applyView(next)
            go({ item: null })
          }}
        />
        <QuickExport label={label} revision={revision} />
      </SidePanel>
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/vault"
        title="Vault settings"
        fields={{
          inheritDefaultLabel: { label: 'Inherit from default', hint: 'Labels see every default key they do not redefine (exports, /kv and /appconfig).' },
          fileName: { label: 'Data file', hint: 'JSON file inside .buswatch-data; changing it loads that file.' },
        }}
      />
    </div>
  )
}
