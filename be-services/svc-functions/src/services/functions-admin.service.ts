import { Injectable } from '@nestjs/common'
import { FunctionHostConfig, FunctionHostStatus, AzureFunction } from './functions.types.js'

const TIMEOUT_MS = 2000

@Injectable()
export class FunctionsAdminService {
  async getHostStatus(config: FunctionHostConfig): Promise<FunctionHostStatus> {
    try {
      const url = `http://${config.host}:${config.port}/admin/host/status`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

      const response = await fetch(url, {
        signal: controller.signal,
      })

      clearTimeout(timeoutId)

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
      const url = `http://${config.host}:${config.port}/admin/functions`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

      const response = await fetch(url, {
        signal: controller.signal,
        headers: config.masterKey ? { 'x-functions-key': config.masterKey } : {},
      })

      clearTimeout(timeoutId)

      if (!response.ok) {
        return []
      }

      const data = await response.json()
      return data.functions || []
    } catch {
      return []
    }
  }

  async invokeFunctionTimer(
    config: FunctionHostConfig,
    functionName: string,
  ): Promise<{ statusCode: number; responseTime: number; body: unknown; headers: Record<string, string> }> {
    try {
      const startTime = performance.now()
      const url = `http://${config.host}:${config.port}/admin/functions/${functionName}`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

      const response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: config.masterKey ? { 'x-functions-key': config.masterKey } : {},
        body: JSON.stringify({}),
      })

      clearTimeout(timeoutId)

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

      return { statusCode: response.status, responseTime, body, headers }
    } catch (error) {
      return {
        statusCode: 0,
        responseTime: TIMEOUT_MS,
        body: { error: error instanceof Error ? error.message : 'Unknown error' },
        headers: {},
      }
    }
  }

  async invokeHttpFunction(
    config: FunctionHostConfig,
    functionName: string,
    method: string,
    payload?: unknown,
  ): Promise<{ statusCode: number; responseTime: number; body: unknown; headers: Record<string, string> }> {
    try {
      const startTime = performance.now()
      const url = `http://${config.host}:${config.port}/api/${functionName}`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS)

      const response = await fetch(url, {
        method,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(config.masterKey ? { 'x-functions-key': config.masterKey } : {}),
        },
        body: payload ? JSON.stringify(payload) : undefined,
      })

      clearTimeout(timeoutId)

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

      return { statusCode: response.status, responseTime, body, headers }
    } catch (error) {
      return {
        statusCode: 0,
        responseTime: TIMEOUT_MS,
        body: { error: error instanceof Error ? error.message : 'Unknown error' },
        headers: {},
      }
    }
  }
}
