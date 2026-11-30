import { Injectable } from '@nestjs/common'
import Docker from 'dockerode'
import type { EnsureContainerOptions, ComposeUpOptions } from './infra.types.js'
import { HotConfigService } from './hot-config.service.js'

@Injectable()
export class DockerOrchestratorService {
  private docker: Docker

  constructor(private hotConfig: HotConfigService) {
    this.initializeDocker()
  }

  private initializeDocker(): void {
    const socket = this.hotConfig.getConfig().dockerSocket

    if (process.platform === 'win32') {
      this.docker = new Docker({
        socketPath: socket,
      })
    } else {
      this.docker = new Docker({
        socketPath: socket,
      })
    }
  }

  async ensureContainerRunning(options: EnsureContainerOptions): Promise<void> {
    try {
      let container = this.docker.getContainer(options.id)

      try {
        const info = await container.inspect()

        if (info.State.Status === 'running') {
          return
        }

        // Container exists but not running, start it
        await container.start()
      } catch (error) {
        // Container doesn't exist, create and start it
        container = await this.docker.createContainer({
          Image: options.image,
          name: options.name,
          Env: Object.entries(options.env || {}).map(([k, v]) => `${k}=${v}`),
          HostConfig: {
            PortBindings: options.ports
              ? Object.entries(options.ports).reduce(
                  (acc, [containerPort, hostPort]) => {
                    acc[`${containerPort}/tcp`] = [{ HostPort: hostPort.toString() }]
                    return acc
                  },
                  {} as Record<string, Array<{ HostPort: string }>>
                )
              : undefined,
            Binds: options.mounts?.map((m) => `${m.source}:${m.target}`) || [],
          },
        })

        await container.start()
      }
    } catch (error) {
      console.error('Failed to ensure container running:', error)
      throw error
    }
  }

  async stopContainer(containerId: string): Promise<void> {
    try {
      const container = this.docker.getContainer(containerId)
      await container.stop()
    } catch (error) {
      console.error('Failed to stop container:', error)
      throw error
    }
  }

  async restartContainer(containerId: string): Promise<void> {
    try {
      const container = this.docker.getContainer(containerId)
      await container.restart()
    } catch (error) {
      console.error('Failed to restart container:', error)
      throw error
    }
  }

  async startContainer(containerId: string): Promise<void> {
    try {
      const container = this.docker.getContainer(containerId)
      await container.start()
    } catch (error) {
      console.error('Failed to start container:', error)
      throw error
    }
  }

  async composeUp(options: ComposeUpOptions): Promise<void> {
    // This is a stub for now. Full docker-compose integration would require
    // docker-compose library or spawning docker-compose CLI.
    console.log(`Compose up requested for: ${options.filePath}`)

    // In production, you'd use docker-compose SDK or spawn process
    // For now, emit event via WebSocket
  }

  async getContainers(): Promise<any[]> {
    try {
      return await this.docker.listContainers({ all: true })
    } catch (error) {
      console.error('Failed to list containers:', error)
      throw error
    }
  }

  async inspectContainer(containerId: string): Promise<any> {
    try {
      const container = this.docker.getContainer(containerId)
      return await container.inspect()
    } catch (error) {
      console.error('Failed to inspect container:', error)
      throw error
    }
  }

  async getContainerStats(containerId: string): Promise<any> {
    try {
      const container = this.docker.getContainer(containerId)
      return new Promise((resolve, reject) => {
        container.stats({ stream: false }, (err, stats) => {
          if (err) reject(err)
          else resolve(stats)
        })
      })
    } catch (error) {
      console.error('Failed to get container stats:', error)
      throw error
    }
  }

  async getContainerLogs(containerId: string): Promise<string> {
    try {
      const container = this.docker.getContainer(containerId)
      return new Promise((resolve, reject) => {
        container.logs({ stdout: true, stderr: true, tail: 200 }, (err: any, stream: any) => {
          if (err) {
            reject(err)
            return
          }

          let logs = ''
          if (stream) {
            stream.on('data', (chunk: Buffer) => {
              logs += chunk.toString('utf-8')
            })
            stream.on('end', () => {
              // Remove ANSI codes
              const clean = logs.replace(/\x1B\[[0-9;]*m/g, '')
              resolve(clean)
            })
            stream.on('error', reject)
          }
        })
      })
    } catch (error) {
      console.error('Failed to get container logs:', error)
      throw error
    }
  }
}
