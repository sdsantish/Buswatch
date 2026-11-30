import { apiFetch } from '@buswatch/shared-sdk'

export interface Health {
  status: 'up' | 'down'
  latencyMs: number
  detail: string
  endpoint?: string
}

export interface ContainerSummary {
  name: string
  lastModified?: string
  blobCount: number
  blobCountCapped: boolean
}

export interface BlobSummary {
  name: string
  size: number
  lastModified?: string
  contentType?: string
}

const blobPath = (container: string) => `/api/storage/containers/${encodeURIComponent(container)}`

export const blobApi = {
  status: () => apiFetch<Health>('/api/storage/status'),
  containers: () => apiFetch<ContainerSummary[]>('/api/storage/containers'),
  createContainer: (name: string) =>
    apiFetch<{ name: string }>('/api/storage/containers', { method: 'POST', body: JSON.stringify({ name }) }),
  blobs: (container: string) => apiFetch<BlobSummary[]>(`${blobPath(container)}/blobs`),
  upload: (container: string, files: File[]) => {
    const form = new FormData()
    files.forEach((file) => form.append('files', file, file.name))
    return apiFetch<{ uploaded: string[] }>(`${blobPath(container)}/blobs`, { method: 'POST', body: form })
  },
  contentUrl: (container: string, name: string, download = false) =>
    `${blobPath(container)}/blob?name=${encodeURIComponent(name)}${download ? '&download=1' : ''}`,
  sasUrl: (container: string, name: string) =>
    apiFetch<{ url: string; expiresOn: string }>(`${blobPath(container)}/blob/url?name=${encodeURIComponent(name)}`),
  remove: (container: string, name: string) =>
    apiFetch<void>(`${blobPath(container)}/blob?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
}
