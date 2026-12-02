import { useRef, useState, type DragEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Editor from '@monaco-editor/react'
import { Braces, CircleAlert, CloudUpload, FilePlus2, FolderInput } from 'lucide-react'
import { formatBytes, toast, validateJson } from '@buswatch/shared-sdk'
import { cx, defineMonacoTheme, monacoBaseOptions, Pill, SidePanel } from '@buswatch/shared-sdk/ui'
import { azuriteService } from '../services/azuriteService'
import type { UploadJob } from '../hooks/useUploader'

const CONTENT_TYPES = ['application/json', 'text/plain', 'text/csv', 'application/xml']

function normalizePrefix(value: string): string {
  const trimmed = value.trim().replace(/^\/+/, '').replace(/\/{2,}/g, '/')
  return trimmed && !trimmed.endsWith('/') ? `${trimmed}/` : trimmed
}

export function UploadWorkbench({
  container,
  prefix,
  jobs,
  onUpload,
  onCreated,
}: {
  container: string
  /** Carpeta actual del explorador: destino por defecto. */
  prefix: string
  jobs: UploadJob[]
  onUpload: (files: File[], prefix: string) => void
  onCreated: (name: string) => void
}) {
  const queryClient = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const [target, setTarget] = useState(prefix)
  const [dragging, setDragging] = useState(false)
  const [name, setName] = useState('sample.json')
  const [contentType, setContentType] = useState('application/json')
  const [content, setContent] = useState('{\n  "id": "evt-001",\n  "createdAt": "' + new Date().toISOString() + '"\n}')
  const targetPrefix = normalizePrefix(target)
  const isJson = /json/.test(contentType)
  const validation = isJson ? validateJson(content) : { ok: true as const }
  const fullName = `${targetPrefix}${name.trim()}`

  const create = useMutation({
    mutationFn: () => azuriteService.createText(container, fullName, content, contentType),
    onSuccess: (result) => {
      toast.success(`Created ${result.name}`, { description: formatBytes(result.size) })
      void queryClient.invalidateQueries({ queryKey: ['blob', 'list', container] })
      onCreated(result.name)
    },
    onError: (error) => toast.error(error.message),
  })

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    if (event.dataTransfer.files.length) onUpload(Array.from(event.dataTransfer.files), targetPrefix)
  }
  const pending = jobs.filter((job) => job.container === container && job.status === 'uploading')

  return (
    <SidePanel id="storage.UploadWorkbench" side="right" defaultWidth={440} className="flex flex-col border-l border-line bg-surface">
      <header className="flex h-12 items-center justify-between border-b border-line px-4">
        <div className="min-w-0">
          <div className="label">Upload</div>
          <div className="truncate font-mono text-xs" title={`${container}/${targetPrefix}`}>→ {container}/{targetPrefix}</div>
        </div>
        {pending.length > 0 && <Pill tone="act">{pending.length} uploading</Pill>}
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        <label className="block">
          <span className="mb-1 flex items-center gap-1.5 text-[11px] text-faint"><FolderInput size={12} /> Target folder prefix</span>
          <input value={target} onChange={(event) => setTarget(event.target.value)} placeholder="year/month/day/ (empty = container root)" className="input font-mono" spellCheck={false} />
          <span className="mt-1 block text-[10px] text-ghost">
            {targetPrefix ? `Blobs land in ${container}/${targetPrefix}` : 'Blobs land at the container root'} · partitioned paths become virtual folders
          </span>
        </label>

        <button
          onClick={() => fileInput.current?.click()}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cx(
            'flex w-full flex-col items-center gap-2 rounded-md border border-dashed py-8 text-center transition-colors',
            dragging ? 'border-act bg-act-soft' : 'border-line-strong hover:border-act-line hover:bg-act-soft',
          )}
        >
          <CloudUpload size={22} className="text-faint" />
          <span className="text-sm font-medium">Drop files or click to choose</span>
          <span className="text-[11px] text-faint">Several files at once · streamed to Azurite · up to 1 GB each</span>
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            onUpload(Array.from(event.target.files ?? []), targetPrefix)
            event.target.value = ''
          }}
        />

        <section className="space-y-2 border-t border-line pt-4">
          <div className="flex items-center justify-between">
            <span className="label flex items-center gap-1.5"><FilePlus2 size={12} /> New blob from text</span>
            {isJson && (
              <button
                className="btn btn-ghost h-6 px-1.5"
                disabled={!validation.ok}
                onClick={() => setContent(JSON.stringify(JSON.parse(content), null, 2))}
                title="Prettify JSON"
              >
                <Braces size={12} /> Format
              </button>
            )}
          </div>
          <div className="grid grid-cols-[1fr_150px] gap-2">
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="file name" className="input font-mono" spellCheck={false} aria-label="Blob name" />
            <select value={contentType} onChange={(event) => setContentType(event.target.value)} className="input cursor-pointer" aria-label="Content-Type">
              {CONTENT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
          </div>
          <div className={cx('overflow-hidden rounded border', validation.ok ? 'border-line' : 'border-danger-line')}>
            <Editor
              height={220}
              language={isJson ? 'json' : contentType === 'application/xml' ? 'xml' : 'plaintext'}
              value={content}
              onChange={(value) => setContent(value ?? '')}
              theme="buswatch"
              beforeMount={defineMonacoTheme}
              options={{ ...monacoBaseOptions, lineNumbers: 'on' }}
            />
          </div>
          {!validation.ok && (
            <p className="flex items-start gap-1.5 text-[11px] text-[#FCA5A5]">
              <CircleAlert size={12} className="mt-0.5 shrink-0" />
              {validation.line ? `Ln ${validation.line}, Col ${validation.column} · ` : ''}
              {validation.message}
            </p>
          )}
          <button className="btn btn-primary w-full" onClick={() => create.mutate()} disabled={!name.trim() || !validation.ok || create.isPending}>
            <FilePlus2 size={12} /> {create.isPending ? 'Creating…' : `Create ${fullName || 'blob'}`}
          </button>
        </section>
      </div>
    </SidePanel>
  )
}
