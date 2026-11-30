import { useEffect, useRef, type ReactNode } from 'react'
import type { BeforeMount } from '@monaco-editor/react'
import { X } from 'lucide-react'

export function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ')
}

type PillTone = 'neutral' | 'ok' | 'warn' | 'act' | 'danger'

const pillTones: Record<PillTone, string> = {
  neutral: 'border-line bg-raised text-muted',
  ok: 'border-ok-line bg-ok-soft text-ok',
  warn: 'border-warn-line bg-warn-soft text-warn',
  act: 'border-act-line bg-act-soft text-[#93C5FD]',
  danger: 'border-danger-line bg-danger-soft text-[#FCA5A5]',
}

export function Pill({
  tone = 'neutral',
  quiet = false,
  children,
  title,
}: {
  tone?: PillTone
  quiet?: boolean
  children: ReactNode
  title?: string
}) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex h-[18px] shrink-0 items-center gap-1 rounded-full border px-1.5 font-mono text-[10px] tabular-nums leading-none',
        quiet ? 'border-transparent bg-transparent text-ghost' : pillTones[tone],
      )}
    >
      {children}
    </span>
  )
}

export function StatusDot({ status }: { status: 'up' | 'down' | 'pending' }) {
  return (
    <span
      className={cx(
        'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
        status === 'up' && 'bg-ok shadow-[0_0_6px_rgba(16,185,129,0.7)]',
        status === 'down' && 'bg-danger',
        status === 'pending' && 'animate-pulse bg-faint',
      )}
    />
  )
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-2 px-6 text-center">
      <div className="mb-1 grid h-10 w-10 place-items-center rounded-md border border-line bg-surface text-faint">{icon}</div>
      <p className="text-sm font-medium text-fg">{title}</p>
      {children && <div className="max-w-sm text-xs text-faint">{children}</div>}
    </div>
  )
}

export function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <div className="rounded border border-danger-line bg-danger-soft px-3 py-2 text-xs text-[#FCA5A5]">{children}</div>
  )
}

/** Modal de confirmación para acciones destructivas. Enter confirma, Escape cancela. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  tone = 'danger',
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  children: ReactNode
  confirmLabel: string
  tone?: 'danger' | 'primary'
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const confirmRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    confirmRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 grid animate-fade-in place-items-center bg-black/60 backdrop-blur-[2px]" onMouseDown={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-[420px] rounded-md border border-line-strong bg-surface shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button className="icon-btn" onClick={onCancel} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        <div className="space-y-2 px-4 py-3 text-xs leading-5 text-muted">{children}</div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
          <button className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button
            ref={confirmRef}
            className={cx('btn', tone === 'danger' ? 'btn-danger' : 'btn-primary')}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Tema de Monaco alineado con los tokens. */
export const defineMonacoTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme('buswatch', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'string.key.json', foreground: '93C5FD' },
      { token: 'string.value.json', foreground: '6EE7B7' },
      { token: 'number', foreground: 'FCD34D' },
      { token: 'keyword.json', foreground: 'C4B5FD' },
    ],
    colors: {
      'editor.background': '#0C0F14',
      'editor.lineHighlightBackground': '#11151C',
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': '#3A424E',
      'editorLineNumber.activeForeground': '#8A93A0',
      'editorGutter.background': '#0C0F14',
      'editor.selectionBackground': '#3B82F64D',
      'editorIndentGuide.background1': '#1A2029',
      'editorWidget.background': '#161B24',
      'editorWidget.border': '#FFFFFF24',
      'scrollbarSlider.background': '#FFFFFF14',
      'scrollbarSlider.hoverBackground': '#FFFFFF24',
      focusBorder: '#00000000',
    },
  })
}

export const monacoBaseOptions = {
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontSize: 12,
  lineHeight: 19,
  fontFamily: '"JetBrains Mono", ui-monospace, Consolas, monospace',
  fontLigatures: false,
  renderLineHighlight: 'line' as const,
  overviewRulerLanes: 0,
  hideCursorInOverviewRuler: true,
  scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
  padding: { top: 10, bottom: 10 },
  tabSize: 2,
  automaticLayout: true,
  stickyScroll: { enabled: false },
}
