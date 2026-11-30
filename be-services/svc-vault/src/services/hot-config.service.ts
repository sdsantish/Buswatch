import { Injectable, Logger } from '@nestjs/common'
import { randomBytes } from 'crypto'
import * as fs from 'fs/promises'
import * as path from 'path'
import { VaultItem, VaultConfig } from '../types.js'

@Injectable()
export class HotConfigService {
  private logger = new Logger('HotConfigService')
  private readonly configPath: string
  private config: VaultConfig

  constructor() {
    const dataDir = path.join(process.cwd(), '.buswatch-data')
    this.configPath = path.join(dataDir, 'vault.config.json')
    this.config = { items: [], labels: [], version: 1 }
  }

  async initialize(): Promise<void> {
    try {
      const dataDir = path.dirname(this.configPath)
      await fs.mkdir(dataDir, { recursive: true })

      try {
        const data = await fs.readFile(this.configPath, 'utf-8')
        this.config = JSON.parse(data)
        this.logger.log(`Loaded vault config from ${this.configPath}`)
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
    this.logger.debug(`Persisted config to ${this.configPath}`)
  }

  async getItems(): Promise<VaultItem[]> {
    return this.config.items
  }

  async getItem(id: string): Promise<VaultItem | null> {
    return this.config.items.find((item) => item.id === id) || null
  }

  async createItem(data: Omit<VaultItem, 'id' | 'updated'>): Promise<VaultItem> {
    const id = `item-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    const item: VaultItem = { ...data, id, updated: Date.now() }
    this.config.items.push(item)

    if (!this.config.labels.includes(data.label)) {
      this.config.labels.push(data.label)
      this.config.labels.sort()
    }

    await this.persist()
    return item
  }

  async updateItem(id: string, updates: Partial<Omit<VaultItem, 'id'>>): Promise<VaultItem | null> {
    const index = this.config.items.findIndex((item) => item.id === id)
    if (index === -1) return null

    this.config.items[index] = {
      ...this.config.items[index],
      ...updates,
      updated: Date.now(),
    }

    if (updates.label && !this.config.labels.includes(updates.label)) {
      this.config.labels.push(updates.label)
      this.config.labels.sort()
    }

    await this.persist()
    return this.config.items[index]
  }

  async toggleItem(id: string): Promise<VaultItem | null> {
    const item = this.config.items.find((item) => item.id === id)
    if (!item) return null

    item.enabled = !item.enabled
    item.updated = Date.now()
    await this.persist()
    return item
  }

  async deleteItem(id: string): Promise<boolean> {
    const index = this.config.items.findIndex((item) => item.id === id)
    if (index === -1) return false

    this.config.items.splice(index, 1)
    await this.persist()
    return true
  }

  generateSecret(): string {
    return randomBytes(32).toString('hex')
  }
}
