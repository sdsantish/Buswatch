export interface FunctionHostConfig {
  dockerSocket: string
  composeFilePaths: Array<{ filePath: string; label: string }>
}

export interface DockerContainerInfo {
  id: string
  name: string
  image: string
  state: 'running' | 'exited' | 'restarting' | 'paused' | 'dead'
  uptime?: string
  ports: Array<{ host: number; container: number; protocol: string }>
  compose_project?: string
  labels: Record<string, string>
}

export interface ContainerStatsInfo {
  cpu_percent: number
  memory_usage: number
  memory_limit: number
  memory_percent: number
}

export interface EnsureContainerOptions {
  id: string
  image: string
  name: string
  ports?: { [containerPort: string]: number }
  env?: { [key: string]: string }
  mounts?: Array<{ source: string; target: string }>
}

export interface ComposeUpOptions {
  filePath: string
  serviceName?: string
}
