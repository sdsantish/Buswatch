import { Injectable } from '@nestjs/common'
import * as fs from 'fs'
import * as path from 'path'
import type { FunctionHostConfig } from './infra.types.js'

@Injectable()
export class HotConfigService {
  private configPath: string
  private config: FunctionHostConfig

  constructor() {
    const dataDir = process.env.BUSWATCH_DATA_DIR || '.buswatch-data'
    this.configPath = path.join(dataDir, 'infra.config.json')
    this.config = this.loadSync()
  }

  private loadSync(): FunctionHostConfig {
    try {
      if (fs.existsSync(this.configPath)) {
        const content = fs.readFileSync(this.configPath, 'utf-8')
        return JSON.parse(content)
      }
    } catch {
      // File doesn't exist or parse error, use defaults
    }

    const defaults: FunctionHostConfig = {
      dockerSocket: process.platform === 'win32' ? '//./pipe/docker_engine' : '/var/run/docker.sock',
      composeFilePaths: [],
    }

    this.config = defaults
    this.persistSync()
    return defaults
  }

  private persistSync(): void {
    try {
      const dataDir = path.dirname(this.configPath)
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true })
      }
      fs.writeFileSync(this.configPath, JSON.stringify(this.config, null, 2), 'utf-8')
    } catch (error) {
      console.error('Failed to persist config:', error)
    }
  }

  getConfig(): FunctionHostConfig {
    return this.config
  }

  updateConfig(partial: Partial<FunctionHostConfig>): FunctionHostConfig {
    this.config = { ...this.config, ...partial }
    this.persistSync()
    return this.config
  }

  addComposePath(filePath: string, label: string): void {
    if (!this.config.composeFilePaths.some((cp) => cp.filePath === filePath)) {
      this.config.composeFilePaths.push({ filePath, label })
      this.persistSync()
    }
  }

  removeComposePath(filePath: string): void {
    this.config.composeFilePaths = this.config.composeFilePaths.filter((cp) => cp.filePath !== filePath)
    this.persistSync()
  }
}
