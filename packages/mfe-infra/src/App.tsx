import { useEffect, useState, useCallback } from 'react'
import { BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { StackList } from './components/StackList.js'
import { ControlPanel } from './components/ControlPanel.js'
import { Invoker } from './components/Invoker.js'
import { infraAdminService, type DockerContainer, type ContainerStats } from './services/infra-admin.service.js'

function App(_props: BuswatchRemoteProps) {
  const [containers, setContainers] = useState<DockerContainer[]>([])
  const [selectedContainer, setSelectedContainer] = useState<DockerContainer | null>(null)
  const [selectedStack, setSelectedStack] = useState<string | null>(null)
  const [stateFilter, setStateFilter] = useState('')
  const [statsMap, setStatsMap] = useState<Map<string, ContainerStats>>(new Map())
  const [isLoading, setIsLoading] = useState(true)
  const [autoRefresh] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)

  const refreshContainers = useCallback(async () => {
    setIsRefreshing(true)
    try {
      const data = await infraAdminService.getContainers()
      setContainers(data)

      // Fetch stats for running containers
      const stats = new Map<string, ContainerStats>()
      await Promise.allSettled(
        data
          .filter((c) => c.state === 'running')
          .map(async (c) => {
            try {
              const stat = await infraAdminService.getContainerStats(c.id)
              stats.set(c.id, stat)
            } catch (error) {
              console.error(`Failed to fetch stats for ${c.name}:`, error)
            }
          })
      )
      setStatsMap(stats)

      setIsLoading(false)
    } catch (error) {
      console.error('Failed to refresh containers:', error)
      setIsLoading(false)
    } finally {
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    refreshContainers()
    if (!autoRefresh) return

    const interval = setInterval(() => {
      refreshContainers()
    }, 5000)

    return () => clearInterval(interval)
  }, [autoRefresh, refreshContainers])

  const handleAction = async (id: string, action: 'start' | 'stop' | 'restart') => {
    try {
      await infraAdminService.containerAction(id, action)
      await refreshContainers()
    } catch (error) {
      console.error(`Failed to ${action} container:`, error)
    }
  }

  return (
    <div className="h-screen bg-black text-white overflow-hidden">
      <style>{`
        * {
          scrollbar-width: thin;
          scrollbar-color: rgba(100, 116, 139, 0.5) transparent;
        }
        *::-webkit-scrollbar {
          width: 8px;
          height: 8px;
        }
        *::-webkit-scrollbar-track {
          background: transparent;
        }
        *::-webkit-scrollbar-thumb {
          background: rgba(100, 116, 139, 0.5);
          border-radius: 4px;
        }
        *::-webkit-scrollbar-thumb:hover {
          background: rgba(100, 116, 139, 0.8);
        }
      `}</style>

      {/* 3-Column Workspace */}
      <div className="grid grid-cols-3 gap-0 h-full">
        {/* Left: Stacks & Filters (1/4) */}
        <div className="min-w-0 overflow-hidden">
          <StackList
            containers={containers}
            selectedStack={selectedStack}
            onStackSelect={setSelectedStack}
            stateFilter={stateFilter}
            onStateFilterChange={setStateFilter}
            isRefreshing={isRefreshing}
          />
        </div>

        {/* Center: Container Grid (1/2) */}
        <div className="min-w-0 col-span-1 overflow-hidden">
          <ControlPanel
            containers={containers}
            selectedContainer={selectedContainer}
            onContainerSelect={setSelectedContainer}
            onAction={handleAction}
            statsMap={statsMap}
            isLoading={isLoading}
            selectedStack={selectedStack}
            stateFilter={stateFilter}
          />
        </div>

        {/* Right: Logs & Inspect (1/4) */}
        <div className="min-w-0 overflow-hidden">
          <Invoker selectedContainer={selectedContainer} onRefresh={refreshContainers} />
        </div>
      </div>
    </div>
  )
}

export default App
