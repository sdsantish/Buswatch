import { useCallback, useEffect, useMemo, useState } from 'react'
import { ClipboardPaste, Copy, Download, House, RefreshCw, RotateCcw, Upload, Waypoints, X } from 'lucide-react'
import {
  REMOTES,
  REMOTE_OVERRIDES_KEY,
  applyWorkspace,
  copyText,
  createToast,
  devCommand,
  downloadWorkspace,
  exportWorkspace,
  getBus,
  getRemote,
  parseWorkspace,
  remoteByRoute,
  useStoredState,
  type BuswatchRemoteProps,
  type NavigationParams,
  type RemoteDefinition,
  type RemoteId,
  type TraceContext,
  type WorkspaceConfig,
} from '@buswatch/shared-sdk'
import { BusToaster, ConfirmDialog } from '@buswatch/shared-sdk/ui'
import { navigateTo, useLocationState } from './router'
import { registerAll, resolveEntry, useRemoteHealth, type RemoteOverrides } from './remotes'
import { RemoteIcon } from './icons'
import { ActivityBar, shortcutFor } from './components/ActivityBar'
import { Header, modKey } from './components/Header'
import { CommandPalette, type PaletteCommand } from './components/CommandPalette'
import { RemoteHost } from './components/RemoteHost'
import { Home } from './components/Home'

const bus = getBus()
const toast = createToast('shell')
const LAST_PARAMS_KEY = 'buswatch.shell.lastParams'

export default function App() {
  const location = useLocationState()
  const remote = remoteByRoute(location.pathname)
  const isHome = location.pathname === '/'
  const [overrides, setOverrides] = useStoredState<RemoteOverrides>(REMOTE_OVERRIDES_KEY, {})
  const [lastParams, setLastParams] = useStoredState<Partial<Record<RemoteId, NavigationParams>>>(LAST_PARAMS_KEY, {})
  const [crumbs, setCrumbs] = useState<Partial<Record<RemoteId, string[]>>>({})
  const [trace, setTrace] = useState<TraceContext | null>(() => bus.last('trace:correlate') ?? null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [pendingImport, setPendingImport] = useState<{ config: WorkspaceConfig; fileName: string } | null>(null)

  const entries = useMemo(
    () => Object.fromEntries(REMOTES.map((item) => [item.id, resolveEntry(item, overrides)])) as Record<RemoteId, ReturnType<typeof resolveEntry>>,
    [overrides],
  )
  const entryUrls = useMemo(
    () => Object.fromEntries(REMOTES.map((item) => [item.id, entries[item.id].url])) as Record<RemoteId, string>,
    [entries],
  )
  const { health, check } = useRemoteHealth(entryUrls)

  // Cambió una URL (override o workspace importado): re-registrar con la caché limpia.
  useEffect(() => registerAll(overrides, undefined, true), [overrides])

  const openModule = useCallback(
    (target: RemoteDefinition, params?: NavigationParams, replace = false) => {
      navigateTo(target.route, params ?? lastParams[target.id] ?? {}, replace)
    },
    [lastParams],
  )
  const goHome = () => navigateTo('/')

  // Recordar los últimos parámetros de cada módulo y avisarle al remote montado cuando cambian.
  useEffect(() => {
    if (!remote) return
    setLastParams((previous) => ({ ...previous, [remote.id]: location.params }))
    bus.emit('shell:params', { module: remote.id, params: location.params })
  }, [remote, location, setLastParams])

  useEffect(() => {
    const offs = [
      bus.on('shell:navigate', ({ module, params, replace }) => navigateTo(getRemote(module).route, params ?? {}, replace)),
      bus.on('shell:breadcrumb', ({ module, items }) => setCrumbs((previous) => ({ ...previous, [module]: items }))),
      bus.on('trace:correlate', setTrace),
      bus.on('trace:clear', () => setTrace(null)),
    ]
    return () => offs.forEach((off) => off())
  }, [])

  useEffect(() => {
    const parts = remote ? [...(crumbs[remote.id] ?? []).slice(-1), remote.title] : []
    document.title = [...parts, 'Buswatch'].join(' · ')
  }, [remote, crumbs])

  // Atajos globales en fase de captura: deben ganarle a Monaco (que usa Ctrl+K como acorde).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        event.stopPropagation()
        setPaletteOpen((open) => !open)
        return
      }
      const digit = /^Digit([0-9])$/.exec(event.code)
      if (event.altKey && !event.ctrlKey && !event.metaKey && digit) {
        event.preventDefault()
        event.stopPropagation()
        setPaletteOpen(false)
        const module = REMOTES[(Number(digit[1]) + 9) % 10]
        if (module) openModule(module)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [openModule])

  const startTrace = useCallback((correlationId: string) => {
    bus.emit('trace:correlate', { correlationId, source: 'shell', at: new Date().toISOString() })
  }, [])
  const clearTrace = useCallback(() => bus.emit('trace:clear', { source: 'shell' }), [])

  const exportNow = useCallback(() => {
    const config = exportWorkspace()
    downloadWorkspace(config)
    toast.success('Workspace exported', {
      description: `${Object.keys(config.storage).length} settings · ${Object.keys(config.remotes).length} remote URL overrides`,
    })
  }, [])

  const importFile = useCallback(async (file: File) => {
    try {
      setPendingImport({ config: parseWorkspace(await file.text()), fileName: file.name })
    } catch (error) {
      toast.error(`Can’t import ${file.name}`, { description: error instanceof Error ? error.message : String(error) })
    }
  }, [])

  const pickImportFile = useCallback(() => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.onchange = () => {
      const file = input.files?.[0]
      if (file) void importFile(file)
    }
    input.click()
  }, [importFile])

  const confirmImport = () => {
    if (!pendingImport) return
    const keys = applyWorkspace(pendingImport.config)
    bus.emit('workspace:imported', { keys })
    setPendingImport(null)
    toast.success('Workspace imported', { description: `${Object.keys(pendingImport.config.storage).length} settings applied` })
  }

  const retryRemote = useCallback(
    async (id: RemoteId) => {
      registerAll(overrides, [id], true)
      return (await check([id]))[id]
    },
    [overrides, check],
  )

  const saveEntry = (id: RemoteId, url: string | null) => {
    setOverrides((previous) => {
      const next = { ...previous }
      if (url) next[id] = { url }
      else delete next[id]
      return next
    })
    toast.success(url ? `${getRemote(id).title} now loads from ${url}` : `${getRemote(id).title} back to its default URL`)
  }

  const commands = useMemo<PaletteCommand[]>(() => {
    const list: PaletteCommand[] = [
      { id: 'home', group: 'Modules', title: 'Home', subtitle: 'All modules and their status', icon: <House size={15} />, run: goHome },
      ...REMOTES.map((item) => {
        const state = health[item.id]
        return {
          id: `open-${item.id}`,
          group: 'Modules' as const,
          title: item.title,
          subtitle: `${item.route} · ${item.packageName}`,
          keywords: `${item.description} ${item.category}`,
          icon: <RemoteIcon icon={item.icon} size={15} />,
          hint: (
            <>
              <span className={state.status === 'up' ? 'text-ok' : state.status === 'down' ? 'text-warn' : ''}>
                {state.status === 'up' ? 'online' : state.status === 'down' ? 'offline' : '…'}
              </span>
              <span className="kbd">{shortcutFor(item.id)}</span>
            </>
          ),
          run: () => openModule(item),
        }
      }),
      { id: 'export', group: 'Actions', title: 'Export workspace', subtitle: 'Download buswatch-workspace.json', icon: <Download size={15} />, run: exportNow },
      { id: 'import', group: 'Actions', title: 'Import workspace…', subtitle: 'Replace local settings from a buswatch-workspace.json', icon: <Upload size={15} />, run: pickImportFile },
      {
        id: 'trace-clipboard',
        group: 'Actions',
        title: 'Trace id from clipboard',
        subtitle: 'Start a global trace with the copied OperationId / CorrelationId',
        keywords: 'correlation operation paste',
        icon: <ClipboardPaste size={15} />,
        run: async () => {
          try {
            const text = (await navigator.clipboard.readText()).trim()
            if (!text) toast.warning('Clipboard is empty')
            else if (text.length > 200 || /\s/.test(text)) toast.warning('Clipboard does not look like an id', { description: text.slice(0, 80) })
            else startTrace(text)
          } catch {
            toast.error('Clipboard is not readable in this context')
          }
        },
      },
      {
        id: 'recheck',
        group: 'Actions',
        title: 'Recheck all modules',
        subtitle: 'Probe every remoteEntry.js now',
        icon: <RefreshCw size={15} />,
        run: async () => {
          const results = await check()
          const up = Object.values(results).filter((item) => item?.status === 'up').length
          toast.info(`${up} of ${REMOTES.length} modules online`)
        },
      },
    ]
    if (trace) {
      list.push({ id: 'clear-trace', group: 'Actions', title: 'Stop tracing', subtitle: trace.correlationId, icon: <X size={15} />, run: clearTrace })
    } else {
      list.push({ id: 'trace-hint', group: 'Actions', title: 'Trace an id…', subtitle: 'Focus the correlation input in the header', icon: <Waypoints size={15} />, run: () => document.querySelector<HTMLInputElement>('input[aria-label="Global correlation id"]')?.focus() })
    }
    for (const item of REMOTES) {
      if (health[item.id].status === 'down') {
        list.push({
          id: `copy-${item.id}`,
          group: 'Actions',
          title: `Copy start command: ${item.title}`,
          subtitle: devCommand(item),
          keywords: 'offline start run dev',
          icon: <Copy size={15} />,
          run: () => copyText(devCommand(item), 'Command copied'),
        })
      }
      if (overrides[item.id]) {
        list.push({
          id: `reset-${item.id}`,
          group: 'Actions',
          title: `Reset remote URL: ${item.title}`,
          subtitle: overrides[item.id]!.url,
          icon: <RotateCcw size={15} />,
          run: () => saveEntry(item.id, null),
        })
      }
    }
    return list
    // saveEntry solo depende de setOverrides (estable).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [health, trace, overrides, openModule, exportNow, pickImportFile, startTrace, clearTrace, check])

  const remoteProps = useMemo<BuswatchRemoteProps | null>(
    () =>
      remote
        ? {
            moduleId: remote.id,
            basePath: remote.route,
            params: location.params,
            navigate: (params, options) => navigateTo(remote.route, params, options?.replace),
            bus,
            apiBaseUrl: '/api',
            trace: bus.last('trace:correlate') ?? null,
            standalone: false,
          }
        : null,
    [remote, location.params],
  )

  return (
    <div className="flex h-full">
      <BusToaster />
      <ActivityBar activeId={remote?.id} health={health} onSelect={(item) => openModule(item)} onHome={goHome} homeActive={isHome} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          remote={remote}
          crumbs={remote ? crumbs[remote.id] ?? [] : []}
          onHome={goHome}
          onModuleRoot={() => remote && navigateTo(remote.route)}
          onOpenPalette={() => setPaletteOpen(true)}
          trace={trace}
          onTrace={startTrace}
          onClearTrace={clearTrace}
          onExport={exportNow}
          onImportFile={(file) => void importFile(file)}
        />
        <div className="flex min-h-0 flex-1">
          {remote && remoteProps ? (
            <RemoteHost
              key={remote.id}
              remote={remote}
              entry={entries[remote.id].url}
              entrySource={entries[remote.id].source}
              health={health[remote.id]}
              props={remoteProps}
              onRetry={() => retryRemote(remote.id)}
              onSaveEntry={(url) => saveEntry(remote.id, url)}
            />
          ) : isHome ? (
            <Home health={health} entries={entries} onOpen={(item) => openModule(item)} />
          ) : (
            <NotFound pathname={location.pathname} />
          )}
        </div>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />

      <ConfirmDialog
        open={!!pendingImport}
        title="Import workspace?"
        confirmLabel="Replace local settings"
        tone="primary"
        onCancel={() => setPendingImport(null)}
        onConfirm={confirmImport}
      >
        {pendingImport && (
          <>
            <p>
              <span className="font-mono text-fg">{pendingImport.fileName}</span>, exported{' '}
              {new Date(pendingImport.config.exportedAt).toLocaleString()}.
            </p>
            <ul className="list-inside list-disc space-y-0.5">
              <li>{Object.keys(pendingImport.config.storage).length} module settings (saved payloads, drafts, preferences)</li>
              <li>
                {Object.keys(pendingImport.config.remotes).length} remote URL overrides
                {Object.keys(pendingImport.config.remotes).length > 0 && `: ${Object.keys(pendingImport.config.remotes).join(', ')}`}
              </li>
            </ul>
            <p>Your current Buswatch settings in this browser are replaced. Export them first if you want to keep a copy.</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  )
}

function NotFound({ pathname }: { pathname: string }) {
  return (
    <main className="flex flex-1 items-center justify-center bg-base">
      <div className="text-center">
        <p className="font-mono text-sm text-fg">{pathname}</p>
        <p className="mt-1 text-xs text-faint">
          No module is registered at this route. Press <span className="kbd">{modKey} K</span> to jump to one.
        </p>
      </div>
    </main>
  )
}
