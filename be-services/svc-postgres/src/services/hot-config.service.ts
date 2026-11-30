import { Injectable, Logger } from '@nestjs/common'
import * as fs from 'fs/promises'
import * as path from 'path'
import type { PostgresConfig } from '../types.js'

@Injectable()
export class HotConfigService {
  private logger = new Logger('HotConfigService')
  private readonly configPath: string
  private config: PostgresConfig

  constructor() {
    const dataDir = path.join(process.cwd(), '.buswatch-data')
    this.configPath = path.join(dataDir, 'postgres.config.json')
    this.config = {
      host: 'localhost',
      port: 5432,
      database: 'postgres',
      user: 'postgres',
      password: 'postgres',
      schema: 'public',
    }
  }

  async initialize(): Promise<void> {
    try {
      const dataDir = path.dirname(this.configPath)
      await fs.mkdir(dataDir, { recursive: true })

      try {
        const data = await fs.readFile(this.configPath, 'utf-8')
        this.config = JSON.parse(data)
        this.logger.log(`Loaded postgres config from ${this.configPath}`)
      } catch (err) {
        this.logger.log('No existing config, creating default')
        await this.persist()
      }
    } catch (err) {
      this.logger.error('Failed to initialize config', err)
      throw err
    }
  }

  private async persist(): Promise<void> {
    const dataDir = path.dirname(this.configPath)
    await fs.mkdir(dataDir, { recursive: true })
    await fs.writeFile(this.configPath, JSON.stringify(this.config, null, 2))
    this.logger.debug(`Persisted postgres config to ${this.configPath}`)
  }

  getConfig(): PostgresConfig {
    return { ...this.config }
  }

  async updateConfig(newConfig: PostgresConfig): Promise<PostgresConfig> {
    this.config = newConfig
    await this.persist()
    this.logger.log(`Updated postgres config: ${newConfig.host}:${newConfig.port}/${newConfig.database}`)
    return { ...this.config }
  }
}
