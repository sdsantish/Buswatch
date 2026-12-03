import { useCallback, useState } from 'react'
import { toast, uuid } from '@buswatch/shared-sdk'
import { azuriteService, type UploadedBlob } from '../services/azuriteService'

export interface UploadJob {
  id: string
  container: string
  label: string
  sent: number
  total: number
  status: 'uploading' | 'done' | 'failed'
  error?: string
}

/**
 * Subidas en curso con progreso real (bytes enviados por XHR). Lo comparten el drag & drop de la
 * tabla y la zona de carga de la columna derecha.
 */
export function useUploader() {
  const [jobs, setJobs] = useState<UploadJob[]>([])

  const update = (id: string, patch: Partial<UploadJob>) => setJobs((all) => all.map((job) => (job.id === id ? { ...job, ...patch } : job)))

  const upload = useCallback(
    async (container: string, files: File[], options: { prefix?: string; replaceName?: string } = {}): Promise<UploadedBlob[] | null> => {
      if (!files.length) return null
      const id = uuid()
      const total = files.reduce((sum, file) => sum + file.size, 0)
      const label = options.replaceName ? `Replace ${options.replaceName}` : files.length === 1 ? files[0].name : `${files.length} files`
      setJobs((all) => [...all, { id, container, label, sent: 0, total, status: 'uploading' }])
      try {
        const uploaded = await azuriteService.upload(container, files, options, (sent, size) => update(id, { sent, total: size }))
        update(id, { status: 'done', sent: total })
        toast.success(options.replaceName ? `Replaced ${options.replaceName}` : `Uploaded ${uploaded.length} file${uploaded.length === 1 ? '' : 's'} to ${container}`, {
          description: uploaded.slice(0, 3).map((blob) => blob.name).join(', ') + (uploaded.length > 3 ? '…' : ''),
        })
        setTimeout(() => setJobs((all) => all.filter((job) => job.id !== id)), 2500)
        return uploaded
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        update(id, { status: 'failed', error: message })
        toast.error(`Upload failed: ${label}`, { description: message })
        return null
      }
    },
    [],
  )

  const dismiss = (id: string) => setJobs((all) => all.filter((job) => job.id !== id))
  return { jobs, upload, dismiss }
}
