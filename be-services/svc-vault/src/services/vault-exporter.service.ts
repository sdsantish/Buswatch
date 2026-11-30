import { Injectable, Logger } from '@nestjs/common'
import { VaultItem } from '../types.js'

interface ExportOptions {
  format: 'env' | 'json' | 'yaml'
  label?: string
}

@Injectable()
export class VaultExporterService {
  private logger = new Logger('VaultExporterService')

  exportToEnv(items: VaultItem[], label?: string): string {
    const filtered = this.filterByLabel(items, label)
    const enabled = filtered.filter((item) => item.enabled && !item.isFeatureFlag)

    const lines = enabled.map((item) => {
      const key = this.toEnvKey(item.key)
      const value = item.value || ''
      return `${key}=${this.escapeEnvValue(value)}`
    })

    return lines.join('\n') + '\n'
  }

  exportToJson(items: VaultItem[], label?: string): string {
    const filtered = this.filterByLabel(items, label)
    const enabled = filtered.filter((item) => item.enabled)

    const obj: Record<string, any> = {}
    enabled.forEach((item) => {
      if (item.isFeatureFlag) {
        obj[item.key] = item.enabled
      } else {
        obj[item.key] = item.value || ''
      }
    })

    return JSON.stringify(obj, null, 2)
  }

  exportToYaml(items: VaultItem[], label?: string): string {
    const filtered = this.filterByLabel(items, label)
    const enabled = filtered.filter((item) => item.enabled)

    let yaml = ''
    enabled.forEach((item) => {
      const key = item.key.includes('-') || item.key.includes(':') ? `"${item.key}"` : item.key
      const value = item.value || ''
      yaml += `${key}: ${this.escapeYamlValue(value)}\n`
    })

    return yaml
  }

  exportLocalSettings(items: VaultItem[], label?: string): string {
    const filtered = this.filterByLabel(items, label)
    const enabled = filtered.filter((item) => item.enabled && !item.isFeatureFlag)

    const values: Record<string, string> = {}
    enabled.forEach((item) => {
      values[item.key] = item.value || ''
    })

    return JSON.stringify({ Values: values }, null, 2)
  }

  exportApplicationYaml(items: VaultItem[], label?: string): string {
    const filtered = this.filterByLabel(items, label)
    const enabled = filtered.filter((item) => item.enabled && !item.isFeatureFlag)

    let yaml = ''
    enabled.forEach((item) => {
      const yamlKey = this.toYamlKey(item.key)
      const value = this.escapeYamlValue(item.value || '')
      yaml += `${yamlKey}: ${value}\n`
    })

    return yaml
  }

  private filterByLabel(items: VaultItem[], label?: string): VaultItem[] {
    if (!label) return items
    return items.filter((item) => item.label === label)
  }

  private toEnvKey(key: string): string {
    return key.toUpperCase().replace(/[:-]/g, '_')
  }

  private toYamlKey(key: string): string {
    // Convert camelCase/PascalCase to kebab-case for YAML
    return key
      .replace(/([a-z])([A-Z])/g, '$1-$2')
      .replace(/[_]/g, '-')
      .toLowerCase()
  }

  private escapeEnvValue(value: string): string {
    if (value.includes(' ') || value.includes('"') || value.includes("'")) {
      return `"${value.replace(/"/g, '\\"')}"`
    }
    return value
  }

  private escapeYamlValue(value: string): string {
    if (
      value.includes(':') ||
      value.includes('#') ||
      value.includes('"') ||
      value.includes("'") ||
      value.includes('\n')
    ) {
      return `"${value.replace(/"/g, '\\"')}"`
    }
    return value
  }
}
