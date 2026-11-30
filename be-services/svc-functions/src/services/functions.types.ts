export interface FunctionHostConfig {
  host: string
  port: number
  masterKey?: string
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
