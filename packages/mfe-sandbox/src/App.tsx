import { useState, useEffect } from 'react'
import { LeftPanel } from './components/LeftPanel'
import { CenterPanel } from './components/CenterPanel'
import { RightPanel } from './components/RightPanel'
import { SandboxAdminService } from './services/SandboxAdminService'

export default function App() {
  const [status, setStatus] = useState<{ status: string; version: string; endpointCount: number; webhookCount: number; logCount: number } | null>(null)

  useEffect(() => {
    checkStatus()
    const interval = setInterval(checkStatus, 10000)
    return () => clearInterval(interval)
  }, [])

  async function checkStatus() {
    try {
      const data = await SandboxAdminService.getStatus()
      setStatus(data)
    } catch (err) {
      console.error('Failed to check status:', err)
    }
  }

  return (
    <div className="flex flex-col h-screen bg-slate-900 text-white">
      {/* Header */}
      <header className="bg-slate-950 border-b border-slate-700 px-6 py-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-emerald-500">External Sandbox</h1>
          <p className="text-sm text-slate-400">Mock APIs & Webhook Testing</p>
        </div>
        <div className="text-right text-xs text-slate-400">
          <p>{status?.status || 'connecting...'}</p>
          <p>{status?.endpointCount} APIs • {status?.webhookCount} Webhooks</p>
        </div>
      </header>

      {/* Main Layout: 3 columns */}
      <div className="flex flex-1 overflow-hidden">
        {/* Left Column: Endpoints */}
        <div className="w-96 flex flex-col bg-slate-900 overflow-hidden">
          <LeftPanel />
        </div>

        {/* Center Column: Live Traffic */}
        <div className="flex-1 bg-slate-900 overflow-hidden">
          <CenterPanel />
        </div>

        {/* Right Column: Webhooks */}
        <div className="w-96 bg-slate-900 overflow-hidden border-l border-slate-700">
          <RightPanel />
        </div>
      </div>
    </div>
  )
}
