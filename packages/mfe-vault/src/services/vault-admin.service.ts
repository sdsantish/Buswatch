export interface VaultItem {
  id: string
  key: string
  value?: string
  enabled: boolean
  label: string
  description?: string
  contentType?: string
  updated?: number
  isFeatureFlag?: boolean
}

export interface VaultItemResponse {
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

export interface AzureKeyVaultSecret {
  value: string
  id: string
  attributes: {
    enabled: boolean
    updated: number
  }
}

export interface AzureAppConfigFlag {
  id: string
  enabled: boolean
  description?: string
}

export class VaultAdminService {
  private readonly baseUrl: string
  private readonly timeout: number

  constructor(baseUrl: string = 'http://localhost:4006', timeout: number = 2000) {
    this.baseUrl = baseUrl
    this.timeout = timeout
  }

  private async fetchWithTimeout<T>(
    endpoint: string,
    options?: RequestInit
  ): Promise<T> {
    const signal = AbortSignal.timeout(this.timeout)
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...options,
      signal,
    })
    if (!response.ok) {
      throw new Error(`${response.status}: ${response.statusText}`)
    }
    return response.json()
  }

  async getItems(): Promise<VaultItemResponse[]> {
    return this.fetchWithTimeout<VaultItemResponse[]>('/api/vault/kv/items')
  }

  async getItem(id: string): Promise<VaultItemResponse> {
    return this.fetchWithTimeout<VaultItemResponse>(`/api/vault/kv/items/${id}`)
  }

  async createItem(item: Omit<VaultItem, 'id' | 'updated'>): Promise<VaultItemResponse> {
    return this.fetchWithTimeout<VaultItemResponse>('/api/vault/kv/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    })
  }

  async updateItem(id: string, item: Partial<VaultItem>): Promise<VaultItemResponse> {
    return this.fetchWithTimeout<VaultItemResponse>(`/api/vault/kv/items/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    })
  }

  async toggleItem(id: string): Promise<VaultItemResponse> {
    return this.fetchWithTimeout<VaultItemResponse>(`/api/vault/kv/items/${id}/toggle`, {
      method: 'PATCH',
    })
  }

  async deleteItem(id: string): Promise<void> {
    return this.fetchWithTimeout('/api/vault/kv/items/' + id, {
      method: 'DELETE',
    })
  }

  async generateSecret(): Promise<{ secret: string }> {
    return this.fetchWithTimeout<{ secret: string }>('/api/vault/generate-secret', {
      method: 'POST',
    })
  }

  async exportConfig(format: 'env' | 'json' | 'yaml', label?: string): Promise<Blob> {
    const params = new URLSearchParams()
    if (label) params.append('label', label)
    const response = await fetch(`${this.baseUrl}/api/vault/export/${format}?${params}`, {
      signal: AbortSignal.timeout(this.timeout),
    })
    if (!response.ok) {
      throw new Error(`${response.status}: ${response.statusText}`)
    }
    return response.blob()
  }

  async getAzureSecret(name: string, label?: string): Promise<AzureKeyVaultSecret> {
    const params = new URLSearchParams()
    if (label) params.append('label', label)
    return this.fetchWithTimeout<AzureKeyVaultSecret>(`/api/vault/kv/secrets/${name}?${params}`)
  }

  async getAppConfigFlag(key: string, label?: string): Promise<AzureAppConfigFlag> {
    const params = new URLSearchParams()
    if (label) params.append('label', label)
    return this.fetchWithTimeout<AzureAppConfigFlag>(`/api/vault/appconfig/kv/${key}?${params}`)
  }
}

export const vaultAdminService = new VaultAdminService()
