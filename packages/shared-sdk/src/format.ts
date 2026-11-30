import { toast } from './toast'

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

const pad = (value: number, size = 2) => String(value).padStart(size, '0')

/** HH:mm:ss.SSS en hora local. */
export function formatTimeMs(iso?: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

/** Fecha completa local con milisegundos. */
export function formatDateTime(iso?: string): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${formatTimeMs(iso)}`
}

export function formatRelative(iso: string | undefined, now: number): string {
  if (!iso) return '—'
  const diff = Math.round((now - new Date(iso).getTime()) / 1000)
  if (Number.isNaN(diff)) return '—'
  if (diff < 5) return 'just now'
  if (diff < 60) return `${diff}s ago`
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  return `${Math.floor(diff / 86400)}d ago`
}

export async function copyText(text: string, label = 'Copied'): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    toast.success(label)
  } catch {
    toast.error('Clipboard is not available in this context')
  }
}

export function uuid(): string {
  return crypto.randomUUID()
}

/** Valida JSON y ubica el error en línea/columna. */
export function validateJson(text: string): { ok: true } | { ok: false; message: string; line?: number; column?: number } {
  try {
    JSON.parse(text)
    return { ok: true }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid JSON'
    const lineCol = /line (\d+) column (\d+)/.exec(message)
    if (lineCol) return { ok: false, message, line: Number(lineCol[1]), column: Number(lineCol[2]) }
    const position = /position (\d+)/.exec(message)
    if (position) {
      const lines = text.slice(0, Number(position[1])).split('\n')
      return { ok: false, message, line: lines.length, column: lines[lines.length - 1].length + 1 }
    }
    return { ok: false, message }
  }
}

/** fetch JSON contra la API backend con errores legibles. */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const isForm = init?.body instanceof FormData
  const response = await fetch(path, {
    ...init,
    headers: isForm ? init?.headers : { 'Content-Type': 'application/json', ...init?.headers },
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string | string[] } | null
    const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message
    throw new Error(message ?? `Request failed (${response.status})`)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
