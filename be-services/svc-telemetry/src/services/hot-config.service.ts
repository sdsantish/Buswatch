import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { TelemetryConfig } from '../types';

@Injectable()
export class HotConfigService {
  private readonly configPath = path.join(process.cwd(), '.buswatch-data', 'telemetry.config.json');
  private config: TelemetryConfig = {
    ringBufferSize: 1000,
    flushIntervalMs: 100,
    excludeFilter: [],
    excludeServices: [],
  };

  constructor() {
    this.ensureConfigDir();
    this.loadConfig();
  }

  private ensureConfigDir(): void {
    const dir = path.dirname(this.configPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  private loadConfig(): void {
    try {
      if (fs.existsSync(this.configPath)) {
        const data = fs.readFileSync(this.configPath, 'utf-8');
        this.config = { ...this.config, ...JSON.parse(data) };
      } else {
        this.saveConfig();
      }
    } catch (error) {
      console.error('Failed to load telemetry config:', error);
    }
  }

  async saveConfig(): Promise<void> {
    try {
      this.ensureConfigDir();
      await fs.promises.writeFile(
        this.configPath,
        JSON.stringify(this.config, null, 2),
        'utf-8'
      );
    } catch (error) {
      console.error('Failed to save telemetry config:', error);
    }
  }

  getConfig(): TelemetryConfig {
    return { ...this.config };
  }

  async updateConfig(partial: Partial<TelemetryConfig>): Promise<TelemetryConfig> {
    this.config = { ...this.config, ...partial };
    await this.saveConfig();
    return this.getConfig();
  }

  getRingBufferSize(): number {
    return this.config.ringBufferSize;
  }

  getFlushIntervalMs(): number {
    return this.config.flushIntervalMs;
  }

  getExcludeFilter(): string[] {
    return this.config.excludeFilter || [];
  }

  getExcludeServices(): string[] {
    return this.config.excludeServices || [];
  }

  getApplicationInsightsConnectionString(): string | undefined {
    return this.config.applicationInsightsConnectionString;
  }

  async setApplicationInsightsConnectionString(connString: string): Promise<void> {
    this.config.applicationInsightsConnectionString = connString;
    await this.saveConfig();
  }
}
