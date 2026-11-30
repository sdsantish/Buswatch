import React, { useState, useEffect } from 'react'
import { BuswatchRemoteProps } from '@buswatch/shared-sdk'
import { HostList } from './components/HostList'
import { ControlPanel } from './components/ControlPanel'
import { Invoker } from './components/Invoker'
import { FunctionHostConfig, InvocationHistory, FunctionInvokeResult } from './services/functions-admin.service'

function App(props: BuswatchRemoteProps) {
  const [hosts, setHosts] = useState<FunctionHostConfig[]>([])
  const [selectedHostId, setSelectedHostId] = useState<string | null>(null)
  const [history, setHistory] = useState<InvocationHistory[]>([])
  const [lastResult, setLastResult] = useState<FunctionInvokeResult | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  // Load hosts from localStorage (persisted in workspace)
  useEffect(() => {
    const stored = localStorage.getItem('buswatch.function-hosts')
    if (stored) {
      try {
        const parsed = JSON.parse(stored)
        setHosts(parsed)
        if (parsed.length > 0) {
          setSelectedHostId(parsed[0].id)
        }
      } catch {
        // Invalid stored data
      }
    }
  }, [])

  // Save hosts to localStorage
  useEffect(() => {
    localStorage.setItem('buswatch.function-hosts', JSON.stringify(hosts))
  }, [hosts])

  // Update breadcrumb when host selection changes
  useEffect(() => {
    if (selectedHostId && selectedHostId !== null) {
      const host = hosts.find((h) => h.id === selectedHostId)
      if (host) {
        props.setBreadcrumb?.(['Functions', host.name])
      } else {
        props.setBreadcrumb?.(['Functions'])
      }
    } else {
      props.setBreadcrumb?.(['Functions'])
    }
  }, [selectedHostId, hosts, props])

  const selectedHost = hosts.find((h) => h.id === selectedHostId) || null

  const handleAddHost = (config: Omit<FunctionHostConfig, 'id'>) => {
    const id = `host-${Date.now()}`
    const newHost: FunctionHostConfig = { ...config, id }
    setHosts([...hosts, newHost])
    setSelectedHostId(id)
  }

  const handleDeleteHost = (hostId: string) => {
    setHosts(hosts.filter((h) => h.id !== hostId))
    if (selectedHostId === hostId) {
      setSelectedHostId(hosts.length > 1 ? hosts[0].id : null)
    }
  }

  const handleExecute = async (payload?: unknown) => {
    if (!selectedHost) return

    setIsLoading(true)
    try {
      // For now, mock a simple execution
      const result: FunctionInvokeResult = {
        statusCode: 200,
        responseTime: Math.random() * 500 + 100,
        headers: { 'Content-Type': 'application/json' },
        body: { message: 'Function executed successfully', input: payload },
      }

      setLastResult(result)

      const invocation: InvocationHistory = {
        id: `inv-${Date.now()}`,
        timestamp: new Date(),
        hostId: selectedHost.id,
        hostName: selectedHost.name,
        functionName: 'test-function',
        statusCode: result.statusCode,
        duration: result.responseTime,
        method: 'POST',
        success: result.statusCode >= 200 && result.statusCode < 300,
      }

      setHistory([invocation, ...history.slice(0, 49)])
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#070a0e] to-[#0a0d11] text-[#cbd5e1] p-4">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-[#ffffff] mb-1">Azure Functions Admin</h1>
          <p className="text-sm text-[#64748b]">Manage local Azure Functions Core Tools and Docker containers</p>
        </div>

        {/* 3-Column Workspace */}
        <div className="grid grid-cols-3 gap-4 h-[calc(100vh-180px)]">
          {/* Left: Host List */}
          <HostList
            hosts={hosts}
            selectedHostId={selectedHostId}
            onSelectHost={setSelectedHostId}
            onAddHost={handleAddHost}
            onDeleteHost={handleDeleteHost}
          />

          {/* Center: Control Panel */}
          <ControlPanel host={selectedHost} />

          {/* Right: Invoker */}
          <Invoker
            history={history}
            lastResult={lastResult}
            isLoading={isLoading}
            onClearHistory={() => setHistory([])}
            onExecute={handleExecute}
          />
        </div>
      </div>
    </div>
  )
}

export default App
