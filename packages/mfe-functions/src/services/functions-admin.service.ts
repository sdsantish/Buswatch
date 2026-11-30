export interface FunctionHostConfig {
  id: string
  name: string
  host: string
  port: number
  masterKey?: string
  dockerContainerName?: string
}

export interface FunctionHostStatus {
  status: 'Running' | 'Offline'
  version?: string
  processUptime?: number
  error?: string
}

export interface AzureFunction {
  name: string
  language: string
  trigger: string
  bindings: Array<{
    name: string
    type: string
    direction: string
  }>
  config?: Record<string, unknown>
}

export interface FunctionInvokeResult {
  statusCode: number
  responseTime: number
  headers: Record<string, string>
  body: unknown
  error?: string
}

export interface InvocationHistory {
  id: string
  timestamp: Date
  hostId: string
  hostName: string
  functionName: string
  statusCode: number
  duration: number
  method: string
  success: boolean
}

const API_BASE = '/api/functions'
const TIMEOUT_MS = 2000

class FunctionsAdminService {
  async getHostStatus(config: FunctionHostConfig): Promise<FunctionHostStatus> {
    try {
      const url = `${API_BASE}/host-status`
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: config.host,
          port: config.port,
          masterKey: config.masterKey,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      if (!response.ok) {
        return { status: 'Offline', error: `HTTP ${response.status}` }
      }

      return await response.json()
    } catch (error) {
      return {
        status: 'Offline',
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  async getFunctions(config: FunctionHostConfig): Promise<AzureFunction[]> {
    try {
      const url = `${API_BASE}/functions`
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: config.host,
          port: config.port,
          masterKey: config.masterKey,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      if (!response.ok) {
        return []
      }

      return await response.json()
    } catch {
      return []
    }
  }

  async invokeFunctionTimer(
    config: FunctionHostConfig,
    functionName: string,
  ): Promise<FunctionInvokeResult> {
    try {
      const startTime = performance.now()
      const url = `${API_BASE}/invoke-timer`
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: config.host,
          port: config.port,
          functionName,
          masterKey: config.masterKey,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      const duration = performance.now() - startTime
      const responseTime = Math.round(duration)
      const headers: Record<string, string> = {}

      response.headers.forEach((value, key) => {
        headers[key] = value
      })

      let body: unknown
      const contentType = response.headers.get('content-type')
      if (contentType?.includes('application/json')) {
        body = await response.json()
      } else {
        body = await response.text()
      }

      return {
        statusCode: response.status,
        responseTime,
        headers,
        body,
      }
    } catch (error) {
      return {
        statusCode: 0,
        responseTime: TIMEOUT_MS,
        headers: {},
        body: null,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  async invokeHttpFunction(
    config: FunctionHostConfig,
    functionName: string,
    method: string,
    payload?: unknown,
  ): Promise<FunctionInvokeResult> {
    try {
      const startTime = performance.now()
      const url = `${API_BASE}/invoke-http`
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: config.host,
          port: config.port,
          functionName,
          method,
          payload,
          masterKey: config.masterKey,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      const duration = performance.now() - startTime
      const responseTime = Math.round(duration)
      const headers: Record<string, string> = {}

      response.headers.forEach((value, key) => {
        headers[key] = value
      })

      let body: unknown
      const contentType = response.headers.get('content-type')
      if (contentType?.includes('application/json')) {
        body = await response.json()
      } else {
        body = await response.text()
      }

      return {
        statusCode: response.status,
        responseTime,
        headers,
        body,
      }
    } catch (error) {
      return {
        statusCode: 0,
        responseTime: TIMEOUT_MS,
        headers: {},
        body: null,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  async startContainer(dockerContainerName: string): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await fetch(`${API_BASE}/start-container`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dockerContainerName }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })

      if (!response.ok) {
        const error = await response.text()
        return { success: false, error }
      }

      return { success: true }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }
}

export const functionsAdminService = new FunctionsAdminService()
