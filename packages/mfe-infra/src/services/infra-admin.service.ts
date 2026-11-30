export interface DockerContainer {
  id: string
  name: string
  image: string
  state: 'running' | 'exited' | 'restarting' | 'paused' | 'dead'
  uptime?: string
  ports: Array<{ host: number; container: number; protocol: string }>
  compose_project?: string
  labels: Record<string, string>
}

export interface ContainerStats {
  cpu_percent: number
  memory_usage: number
  memory_limit: number
  memory_percent: number
}

export interface ContainerLogs {
  logs: string
}

export interface ContainerInspect {
  env: Record<string, string>
  networks: Record<string, { ip_address: string; aliases: string[] }>
  mounts: Array<{ source: string; destination: string; mode: string }>
}

export interface DockerHost {
  connected: boolean
  error?: string
}

export class InfraAdminService {
  private readonly baseUrl: string
  private readonly timeout: number

  constructor(baseUrl: string = 'http://localhost:4009', timeout: number = 2000) {
    this.baseUrl = baseUrl
    this.timeout = timeout
  }

  private async fetchWithTimeout<T>(
    endpoint: string,
    options?: RequestInit
  ): Promise<T> {
    const signal = AbortSignal.timeout(this.timeout)
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      signal,
    })
    if (!response.ok) {
      throw new Error(`${response.status}: ${response.statusText}`)
    }
    return response.json()
  }

  async getDockerStatus(): Promise<DockerHost> {
    try {
      return await this.fetchWithTimeout<DockerHost>('/api/infra/status')
    } catch (error) {
      return {
        connected: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }
    }
  }

  async getContainers(): Promise<DockerContainer[]> {
    return this.fetchWithTimeout<DockerContainer[]>('/api/infra/containers')
  }

  async getContainerStats(id: string): Promise<ContainerStats> {
    return this.fetchWithTimeout<ContainerStats>(`/api/infra/containers/${id}/stats`)
  }

  async getContainerLogs(id: string): Promise<ContainerLogs> {
    return this.fetchWithTimeout<ContainerLogs>(`/api/infra/containers/${id}/logs`)
  }

  async getContainerInspect(id: string): Promise<ContainerInspect> {
    return this.fetchWithTimeout<ContainerInspect>(`/api/infra/containers/${id}/inspect`)
  }

  async containerAction(id: string, action: 'start' | 'stop' | 'restart'): Promise<void> {
    return this.fetchWithTimeout(`/api/infra/containers/${id}/${action}`, {
      method: 'POST',
    })
  }

  async composeUp(filePath: string, serviceName?: string): Promise<void> {
    return this.fetchWithTimeout('/api/infra/compose-up', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filePath, serviceName }),
    })
  }

  async getHotConfig(): Promise<Record<string, unknown>> {
    return this.fetchWithTimeout('/api/infra/config')
  }

  async updateHotConfig(config: Record<string, unknown>): Promise<void> {
    return this.fetchWithTimeout('/api/infra/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config),
    })
  }
}

export const infraAdminService = new InfraAdminService()
