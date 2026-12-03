import { apiFetch, networkFailure, responseFailure } from '@buswatch/shared-sdk'

export interface VaultItem {
  id: string
  kind: 'secret' | 'flag'
  key: string
  label: string
  value?: string
  enabled: boolean
  description?: string
  contentType?: string
  createdAt: string
  updatedAt: string
  version: number
}

export interface VaultView {
  labels: string[]
  items: VaultItem[]
  file: string
  inheritDefaultLabel: boolean
}

export type ItemInput = Pick<VaultItem, 'kind' | 'key' | 'label' | 'value' | 'enabled' | 'description' | 'contentType'>

export type ExportFormat = 'env' | 'local.settings.json' | 'yaml'

export const FORMATS: Array<{ id: ExportFormat; label: string; fileName: string }> = [
  { id: 'env', label: '.env', fileName: '.env' },
  { id: 'local.settings.json', label: 'local.settings.json', fileName: 'local.settings.json' },
  { id: 'yaml', label: 'YAML', fileName: 'application-local.yml' },
]

const BASE = '/api/vault'
const body = (method: string, payload?: unknown): RequestInit => ({ method, ...(payload === undefined ? {} : { body: JSON.stringify(payload) }) })

export const vaultApi = {
  items: () => apiFetch<VaultView>(`${BASE}/items`),
  create: (input: ItemInput) => apiFetch<VaultView>(`${BASE}/items`, body('POST', input)),
  update: (id: string, input: ItemInput) => apiFetch<VaultView>(`${BASE}/items/${id}`, body('PUT', input)),
  toggle: (id: string) => apiFetch<VaultView>(`${BASE}/items/${id}/toggle`, body('PATCH')),
  remove: (id: string) => apiFetch<VaultView>(`${BASE}/items/${id}`, body('DELETE')),
  createLabel: (name: string) => apiFetch<VaultView>(`${BASE}/labels`, body('POST', { name })),
  deleteLabel: (name: string) => apiFetch<VaultView>(`${BASE}/labels/${encodeURIComponent(name)}`, body('DELETE')),
  importState: (state: { labels: string[]; items: VaultItem[] }) => apiFetch<VaultView>(`${BASE}/state`, body('PUT', state)),
  exportUrl: (format: ExportFormat, label: string, download = false) => `${BASE}/export/${encodeURIComponent(format)}?label=${encodeURIComponent(label)}${download ? '&download=1' : ''}`,
  async exportText(format: ExportFormat, label: string): Promise<string> {
    const url = this.exportUrl(format, label)
    const response = await fetch(url).catch((error: unknown) => {
      throw networkFailure('GET', url, error)
    })
    if (!response.ok) throw await responseFailure(response, 'GET', url)
    return response.text()
  },
}

export const DEFAULT_LABEL = 'default'
export const STATE_KEY = 'buswatch.vault.state'
export const LABEL_PATTERN = /^[A-Za-z0-9._-]{1,64}$/
export const KEY_PATTERN = /^[A-Za-z0-9._:/-]{1,256}$/
export const FLAG_PATTERN = /^[A-Za-z0-9._-]{1,128}$/

/** Items que ve un label: los propios y los heredados de default (si la herencia está activa). */
export function effectiveItems(view: VaultView, label: string): Array<VaultItem & { inherited: boolean }> {
  const own = view.items.filter((item) => item.label === label).map((item) => ({ ...item, inherited: false }))
  if (label === DEFAULT_LABEL || !view.inheritDefaultLabel) return own
  const overridden = new Set(own.map((item) => `${item.kind}:${item.key}`))
  const inherited = view.items.filter((item) => item.label === DEFAULT_LABEL && !overridden.has(`${item.kind}:${item.key}`)).map((item) => ({ ...item, inherited: true }))
  return [...own, ...inherited].sort((a, b) => a.key.localeCompare(b.key))
}

/** Generadores criptográficos del navegador (Web Crypto). */
export const generators = {
  base64url(bytes = 32) {
    const data = crypto.getRandomValues(new Uint8Array(bytes))
    return btoa(String.fromCharCode(...data)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  },
  hex(bytes = 32) {
    return [...crypto.getRandomValues(new Uint8Array(bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  },
  uuid() {
    return crypto.randomUUID()
  },
}
