import { useCallback, useEffect, useMemo, useState } from 'react'
import { useBreadcrumb, useRealtimeEvent, useRemoteParams, useRoom, type BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { SettingsDialog } from '@buswatch/shared-sdk/ui'
import { STANDALONE, infraApi, isRunning, type Container, type Daemon, type StateFilter, type Stats } from './api'
import { ContainersPanel } from './components/ContainersPanel'
import { StacksPanel } from './components/StacksPanel'
import { Workbench } from './components/Workbench'
import './index.css'

export default function App(props: BuswatchRemoteProps) {
  const params = useRemoteParams(props)
  const [daemon, setDaemon] = useState<Daemon>()
  const [containers, setContainers] = useState<Container[]>([])
  const [stats, setStats] = useState<Stats[]>([])
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  // Deep link: ?stack=, ?container=, ?q= (p. ej. otro módulo pide inspeccionar el puerto 5432).
  const stack = params.stack ?? null
  const selected = params.container ?? null
  const query = params.q ?? ''
  const tab = params.tab === 'env' ? 'env' : 'logs'

  useRoom('infra')

  const go = (next: Record<string, string | null>, replace = true) => {
    const merged: Record<string, string> = { ...params }
    for (const [key, value] of Object.entries(next)) {
      if (value === null || value === '') delete merged[key]
      else merged[key] = value
    }
    props.navigate(merged, { replace })
  }

  const load = useCallback(async (withStats = true) => {
    setLoading(true)
    try {
      const status = await infraApi.daemon()
      setDaemon(status)
      if (!status.reachable) {
        setError(`Docker is not reachable: ${status.error}`)
        setContainers([])
        setStats([])
        return
      }
      const [list, usage] = await Promise.all([infraApi.containers(), withStats ? infraApi.stats() : Promise.resolve(null)])
      setContainers(list)
      if (usage) setStats(usage)
      setError(undefined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => void load(), [load])
  useEffect(() => {
    if (!autoRefresh) return
    const timer = window.setInterval(() => void load(), 5000)
    return () => window.clearInterval(timer)
  }, [autoRefresh, load])

  // Acciones hechas desde cualquier sitio (Spin up de otros módulos, otra pestaña) refrescan la lista.
  useRealtimeEvent('infra:container', () => void load())
  useRealtimeEvent('infra:ensure', (event) => event.phase === 'done' && void load())
  useRealtimeEvent('config:reloaded', (event) => event.module === 'infra' && void load())

  const statsById = useMemo(() => new Map(stats.map((item) => [item.id, item])), [stats])
  const q = query.trim().toLowerCase()
  const visible = containers
    .filter((container) => stack === null || (stack === STANDALONE ? container.stack === null : container.stack === stack))
    .filter((container) => stateFilter === 'all' || (stateFilter === 'running' ? isRunning(container) : !isRunning(container)))
    .filter(
      (container) =>
        !q ||
        container.name.toLowerCase().includes(q) ||
        container.image.toLowerCase().includes(q) ||
        container.ports.some((port) => String(port.publicPort ?? '').includes(q) || String(port.privatePort).includes(q)),
    )
    .sort((a, b) => Number(isRunning(b)) - Number(isRunning(a)) || a.name.localeCompare(b.name))

  const selectedContainer = containers.find((container) => container.name === selected)
  useBreadcrumb('infra', [stack === STANDALONE ? 'Standalone' : (stack ?? selectedContainer?.stack ?? undefined), selected ?? undefined])

  return (
    <div className="flex h-full min-h-0 w-full">
      <StacksPanel
        daemon={daemon}
        containers={containers}
        stats={stats}
        stack={stack}
        onStack={(next) => go({ stack: next })}
        stateFilter={stateFilter}
        onStateFilter={setStateFilter}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <ContainersPanel
        containers={visible}
        stats={statsById}
        error={error}
        loading={loading}
        query={query}
        onQuery={(value) => go({ q: value })}
        autoRefresh={autoRefresh}
        onAutoRefresh={setAutoRefresh}
        onRefresh={() => void load()}
        selected={selected}
        onSelect={(name) => go({ container: name }, false)}
        onChanged={() => void load()}
      />
      <Workbench name={selected} tab={tab} onTab={(next) => go({ tab: next === 'env' ? 'env' : null })} />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        base="/api/infra"
        title="Docker settings"
        fields={{
          dockerHost: { label: 'Docker host', hint: 'Empty = auto (npipe on Windows, /var/run/docker.sock elsewhere, or DOCKER_HOST). e.g. tcp://localhost:2375' },
          composeCommand: { label: 'CLI', hint: 'auto, docker or wsl. Used for compose and when the Docker API is not reachable.' },
          wslDistro: { label: 'WSL distro', hint: 'Empty = default distro.' },
          probeHost: { label: 'Probe host', hint: 'Host used to check published ports. Empty = auto.' },
          composeFiles: { label: 'Compose files', hint: 'Per Buswatch service: { file, service }.' },
        }}
      />
    </div>
  )
}
