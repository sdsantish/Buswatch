import { Injectable } from '@nestjs/common'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'

export interface FunctionHostConfigFile {
  id: string
  name: string
  host: string
  port: number
  masterKey?: string
  dockerContainerName?: string
}

@Injectable()
export class HotConfigService {
  private configPath: string

  constructor() {
    const dataDir = process.env.BUSWATCH_DATA_DIR || '/data'
    this.configPath = path.join(dataDir, 'functions.config.json')
  }

  async loadConfig(): Promise<FunctionHostConfigFile[]> {
    try {
      const content = await fs.readFile(this.configPath, 'utf-8')
      return JSON.parse(content)
    } catch {
      // File doesn't exist or is invalid, return empty array
      return []
    }
  }

  async saveConfig(hosts: FunctionHostConfigFile[]): Promise<void> {
    const dataDir = process.env.BUSWATCH_DATA_DIR || '/data'
    await fs.mkdir(dataDir, { recursive: true })
    await fs.writeFile(this.configPath, JSON.stringify(hosts, null, 2))
  }

  async addHost(host: Omit<FunctionHostConfigFile, 'id'>): Promise<FunctionHostConfigFile> {
    const hosts = await this.loadConfig()
    const newHost: FunctionHostConfigFile = {
      ...host,
      id: `host-${Date.now()}`,
    }
    hosts.push(newHost)
    await this.saveConfig(hosts)
    return newHost
  }

  async updateHost(id: string, host: Partial<Omit<FunctionHostConfigFile, 'id'>>): Promise<void> {
    const hosts = await this.loadConfig()
    const index = hosts.findIndex((h) => h.id === id)
    if (index !== -1) {
      hosts[index] = { ...hosts[index], ...host }
      await this.saveConfig(hosts)
    }
  }

  async deleteHost(id: string): Promise<void> {
    const hosts = await this.loadConfig()
    const filtered = hosts.filter((h) => h.id !== id)
    await this.saveConfig(filtered)
  }
}
