export interface VaultItem {
  id: string
  key: string
  value?: string
  enabled: boolean
  label: string
  description?: string
  contentType?: string
  updated: number
  isFeatureFlag: boolean
}

export interface VaultConfig {
  items: VaultItem[]
  labels: string[]
  version: number
}
