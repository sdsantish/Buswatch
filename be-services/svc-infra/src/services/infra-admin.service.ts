import { Injectable } from '@nestjs/common'
import type { DockerContainerInfo, ContainerStatsInfo } from './infra.types.js'
import { DockerOrchestratorService } from './docker-orchestrator.service.js'

@Injectable()
export class InfraAdminService {
  constructor(private orchestrator: DockerOrchestratorService) {}

  async getContainers(): Promise<DockerContainerInfo[]> {
    try {
      const containers = await this.orchestrator.getContainers()

      return containers.map((c: any) => ({
        id: c.Id.substring(0, 12),
        name: c.Names[0]?.replace(/^\//, '') || 'unknown',
        image: c.Image,
        state: this.normalizeState(c.State),
        uptime: this.formatUptime(c.Created),
        ports: this.extractPorts(c.Ports),
        compose_project: this.extractComposeProject(c.Labels),
        labels: c.Labels || {},
      }))
    } catch (error) {
      console.error('Failed to get containers:', error)
      return []
    }
  }

  async getContainerStats(containerId: string): Promise<ContainerStatsInfo> {
    try {
      const stats = (await this.orchestrator.getContainerStats(containerId)) as any

      const cpuDelta = stats.cpu_stats?.cpu_usage?.total_usage - stats.precpu_stats?.cpu_usage?.total_usage || 0
      const systemDelta = stats.cpu_stats?.system_cpu_usage - stats.precpu_stats?.system_cpu_usage || 0
      const cpuPercent = systemDelta > 0 ? (cpuDelta / systemDelta) * stats.cpu_stats?.online_cpus * 100 : 0

      const memoryUsage = stats.memory_stats?.usage || 0
      const memoryLimit = stats.memory_stats?.limit || 1
      const memoryPercent = (memoryUsage / memoryLimit) * 100

      return {
        cpu_percent: Math.max(0, Math.min(100, cpuPercent)),
        memory_usage: memoryUsage,
        memory_limit: memoryLimit,
        memory_percent: Math.max(0, Math.min(100, memoryPercent)),
      }
    } catch (error) {
      console.error('Failed to get container stats:', error)
      return {
        cpu_percent: 0,
        memory_usage: 0,
        memory_limit: 0,
        memory_percent: 0,
      }
    }
  }

  async getContainerLogs(containerId: string): Promise<{ logs: string }> {
    try {
      const logs = await this.orchestrator.getContainerLogs(containerId)
      return { logs }
    } catch (error) {
      console.error('Failed to get container logs:', error)
      return { logs: '' }
    }
  }

  async getContainerInspect(containerId: string): Promise<Record<string, unknown>> {
    try {
      const inspect = await this.orchestrator.inspectContainer(containerId) as any

      const env: Record<string, string> = {}
      ;(inspect.Config?.Env || []).forEach((envVar: string) => {
        const [key, ...rest] = envVar.split('=')
        env[key] = rest.join('=')
      })

      const networks: Record<string, { ip_address: string; aliases: string[] }> = {}
      Object.entries(inspect.NetworkSettings?.Networks || {}).forEach(([netName, netInfo]: [string, any]) => {
        networks[netName] = {
          ip_address: netInfo.IPAddress || '',
          aliases: netInfo.Aliases || [],
        }
      })

      const mounts = (inspect.Mounts || []).map((mount: any) => ({
        source: mount.Source || '',
        destination: mount.Destination || '',
        mode: mount.Mode || 'rw',
      }))

      return {
        env,
        networks,
        mounts,
      }
    } catch (error) {
      console.error('Failed to inspect container:', error)
      return {
        env: {},
        networks: {},
        mounts: [],
      }
    }
  }

  private normalizeState(state: string): 'running' | 'exited' | 'restarting' | 'paused' | 'dead' {
    switch (state.toLowerCase()) {
      case 'running':
        return 'running'
      case 'exited':
        return 'exited'
      case 'restarting':
        return 'restarting'
      case 'paused':
        return 'paused'
      case 'dead':
        return 'dead'
      default:
        return 'exited'
    }
  }

  private formatUptime(createdTimestamp: number): string {
    const now = Date.now() / 1000
    const uptimeSeconds = now - createdTimestamp
    const hours = Math.floor(uptimeSeconds / 3600)
    const minutes = Math.floor((uptimeSeconds % 3600) / 60)
    const seconds = Math.floor(uptimeSeconds % 60)
    return `${hours}h ${minutes}m ${seconds}s`
  }

  private extractPorts(ports: any[]): Array<{ host: number; container: number; protocol: string }> {
    if (!ports) return []
    return ports
      .filter((p) => p.PublicPort)
      .map((p) => ({
        host: p.PublicPort,
        container: p.PrivatePort,
        protocol: p.Type || 'tcp',
      }))
  }

  private extractComposeProject(labels: Record<string, string> | null): string | undefined {
    if (!labels) return undefined
    return labels['com.docker.compose.project']
  }
}
