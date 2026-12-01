import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, ChevronRight, Copy, FolderCog, History, Lock, LockOpen, Play, RotateCcw, ScanSearch, ShieldCheck, Square, Unlock } from 'lucide-react'
import { copyText, formatDateTime, toast, useRealtimeEvent } from '@buswatch/shared-sdk'
import { ConfirmDialog, EmptyState, ErrorBanner, Pill, cx } from '@buswatch/shared-sdk/ui'
import { errorText, liquibaseApi, type LiquibaseCommand, type LiquibaseSettings, type LiquibaseState } from '../api'

const COMMAND_LABEL: Record<LiquibaseCommand, string> = {
  status: 'status --verbose',
  update: 'update',
  rollback: 'rollback-count 1',
  validate: 'validate',
  'release-locks': 'release-locks',
}

const EXEC_TONE: Record<string, 'ok' | 'warn' | 'act' | 'danger' | 'neutral'> = { EXECUTED: 'ok', RERAN: 'act', MARK_RAN: 'neutral', SKIPPED: 'neutral', FAILED: 'danger' }

function lineTone(line: string): string {
  if (/^\$ /.test(line)) return 'text-[#93C5FD]'
  if (/^✓/.test(line)) return 'text-ok'
  if (/^✗|\bERROR\b|Exception|Unexpected error/i.test(line)) return 'text-[#FCA5A5]'
  if (/\bWARN(ING)?\b/i.test(line)) return 'text-warn'
  if (/executed successfully|ran successfully|Update has been successful|Rollback has been successful/i.test(line)) return 'text-ok'
  return 'text-muted'
}

/** Project settings (changelog folder, master file, mode…) saved in the module's hot config. */
function ProjectSettings({ settings, onSaved }: { settings: LiquibaseSettings; onSaved: () => void }) {
  const [draft, setDraft] = useState(settings)
  const [open, setOpen] = useState(!settings.changelogDir)
  const [busy, setBusy] = useState(false)
  // Only when the saved values change: each refresh brings a new object and would wipe what is being typed.
  const saved = JSON.stringify(settings)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(settings), [saved])
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings)
  const set = <K extends keyof LiquibaseSettings>(key: K, value: LiquibaseSettings[K]) => setDraft((current) => ({ ...current, [key]: value }))

  const save = async () => {
    setBusy(true)
    try {
      await liquibaseApi.saveSettings(draft)
      toast.success('Liquibase settings saved')
      onSaved()
    } catch (failure) {
      toast.error(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border-b border-line px-3 py-2">
      <button className="flex w-full items-center gap-1.5 text-left" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <FolderCog size={12} className="text-faint" />
        <span className="label">Project</span>
        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-faint" title={`${settings.changelogDir} · ${settings.changelogFile}`}>
          {settings.changelogDir ? `${settings.changelogDir} · ${settings.changelogFile}` : 'no changelog folder yet'}
        </span>
        <Pill quiet>{settings.mode === 'docker' ? settings.image : `CLI: ${settings.command}`}</Pill>
      </button>
      {open && (
        <div className="mt-2 grid grid-cols-[1fr_220px] gap-2 text-[10px] text-faint">
          <label className="space-y-1">
            Changelog folder (search path, as in the pipeline)
            <input className="input h-7 font-mono text-[11px]" value={draft.changelogDir} onChange={(event) => set('changelogDir', event.target.value)} placeholder="C:\repos\my-db" spellCheck={false} />
          </label>
          <label className="space-y-1">
            Master changelog (relative)
            <input className="input h-7 font-mono text-[11px]" value={draft.changelogFile} onChange={(event) => set('changelogFile', event.target.value)} placeholder="migrations/changelog.xml" spellCheck={false} />
          </label>
          <div className="grid grid-cols-[150px_1fr] gap-2">
            <label className="space-y-1">
              Runs with
              <select className="input h-7 text-[11px]" value={draft.mode} onChange={(event) => set('mode', event.target.value as LiquibaseSettings['mode'])}>
                <option value="docker">Docker (ephemeral)</option>
                <option value="cli">Local CLI</option>
              </select>
            </label>
            {draft.mode === 'docker' ? (
              <label className="space-y-1">
                Image
                <input className="input h-7 font-mono text-[11px]" value={draft.image} onChange={(event) => set('image', event.target.value)} spellCheck={false} />
              </label>
            ) : (
              <label className="space-y-1">
                Executable
                <input className="input h-7 font-mono text-[11px]" value={draft.command} onChange={(event) => set('command', event.target.value)} spellCheck={false} />
              </label>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              Contexts
              <input className="input h-7 font-mono text-[11px]" value={draft.contexts} onChange={(event) => set('contexts', event.target.value)} placeholder="all" spellCheck={false} />
            </label>
            <label className="space-y-1">
              Schema
              <input className="input h-7 font-mono text-[11px]" value={draft.schema} onChange={(event) => set('schema', event.target.value)} placeholder="engine default" spellCheck={false} />
            </label>
          </div>
          <p className="col-span-2 text-[10px] text-faint">
            Use the same search path and master file as your pipeline: Liquibase stores the path in databasechangelog.filename, and cross-file references (changesetPath) depend on it.
          </p>
          <div className="col-span-2 flex justify-end gap-1.5">
            {dirty && (
              <button className="btn btn-ghost h-7" onClick={() => setDraft(settings)}>
                Discard
              </button>
            )}
            <button className="btn btn-primary h-7" disabled={!dirty || busy} onClick={() => void save()}>
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Liquibase migrations of the selected connection + database: status, update, validate, rollback of the last
 * changeset and release of a stuck lock, with the real output streamed live and the history read from
 * databasechangelog.
 */
export function MigrationsPanel({ connectionId, database, readOnly }: { connectionId: string; database: string; readOnly: boolean }) {
  const [state, setState] = useState<LiquibaseState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lines, setLines] = useState<string[]>([])
  const [running, setRunning] = useState<{ runId: string; command: LiquibaseCommand } | null>(null)
  const [confirm, setConfirm] = useState<LiquibaseCommand | null>(null)
  const consoleRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const next = await liquibaseApi.state(connectionId, database)
      setState(next)
      setError(null)
      // On load, show the current or last run of this connection + database.
      if (next.run && next.run.connectionId === connectionId && next.run.database === database) {
        setLines((current) => (current.length ? current : next.run!.lines))
        if (next.run.status === 'running') setRunning({ runId: next.run.id, command: next.run.command })
      }
    } catch (failure) {
      setError(errorText(failure))
    }
  }, [connectionId, database])

  useEffect(() => {
    setLines([])
    setRunning(null)
    void load()
  }, [load])

  useRealtimeEvent('postgres:liquibase', (event) => {
    if (event.connectionId !== connectionId || event.database !== database) return
    if (event.phase === 'start') {
      setLines([event.line])
      setRunning({ runId: event.runId, command: event.command as LiquibaseCommand })
      return
    }
    setLines((current) => [...current, event.line].slice(-3000))
    if (event.phase === 'done') {
      setRunning(null)
      void load()
      if (event.exitCode === 0) toast.success(`Liquibase ${COMMAND_LABEL[event.command as LiquibaseCommand] ?? event.command} succeeded`)
      else toast.error(`Liquibase ${COMMAND_LABEL[event.command as LiquibaseCommand] ?? event.command} failed`, { description: 'See the console for the reason.' })
    }
  })

  useEffect(() => {
    consoleRef.current?.scrollTo({ top: consoleRef.current.scrollHeight })
  }, [lines.length])

  const execute = async (command: LiquibaseCommand) => {
    setConfirm(null)
    try {
      const started = await liquibaseApi.run(connectionId, database, command)
      setRunning({ runId: started.runId, command })
    } catch (failure) {
      toast.error(errorText(failure))
    }
  }

  // Pending = from the last status, minus what databasechangelog already has (a later update applied them).
  const rows = useMemo(() => {
    if (!state) return []
    const applied = new Set(state.rows.map((row) => `${row.filename}::${row.id}::${row.author}`))
    const pending = (state.pending?.changesets ?? []).filter((item) => !applied.has(`${item.file}::${item.id}::${item.author}`))
    return [
      ...pending.map((item) => ({ key: `p:${item.file}::${item.id}`, status: 'PENDING', id: item.id, author: item.author, file: item.file, executed: null as string | null, order: null as number | null, md5: null as string | null, tag: null as string | null })),
      ...state.rows.map((row) => ({ key: `e:${row.filename}::${row.id}::${row.orderexecuted}`, status: row.exectype, id: row.id, author: row.author, file: row.filename, executed: row.dateexecuted, order: row.orderexecuted, md5: row.md5sum, tag: row.tag })),
    ]
  }, [state])

  const pendingCount = rows.filter((row) => row.status === 'PENDING').length
  const busy = Boolean(running)
  const configured = Boolean(state?.settings.changelogDir)
  const writeTitle = readOnly ? 'Read-only connection' : undefined

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {state && <ProjectSettings settings={state.settings} onSaved={() => void load()} />}

      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2">
        {state?.lock.exists ? (
          state.lock.locked ? (
            <span className="flex items-center gap-1 rounded-full border border-warn-line bg-warn-soft px-2 py-0.5 text-[11px] text-warn" title={`Locked by ${state.lock.lockedBy ?? '?'} since ${formatDateTime(state.lock.lockGranted ?? undefined)}`}>
              <Lock size={11} /> Locked
            </span>
          ) : (
            <span className="flex items-center gap-1 rounded-full border border-ok-line bg-ok-soft px-2 py-0.5 text-[11px] text-ok">
              <LockOpen size={11} /> Unlocked
            </span>
          )
        ) : (
          <span className="text-[11px] text-faint">No databasechangeloglock yet</span>
        )}
        {state?.lock.locked && (
          <button className="btn h-7 px-2 text-warn" disabled={busy || readOnly} title={writeTitle} onClick={() => setConfirm('release-locks')}>
            <Unlock size={12} /> Release lock
          </button>
        )}
        <span className="flex-1" />
        <button className="btn h-7 px-2" disabled={busy || !configured} onClick={() => void execute('status')}>
          <ScanSearch size={12} /> Check status
        </button>
        <button className="btn h-7 px-2" disabled={busy || !configured} onClick={() => void execute('validate')}>
          <ShieldCheck size={12} /> Validate
        </button>
        <button className="btn h-7 px-2" disabled={busy || !configured || readOnly || !state?.rows.length} title={writeTitle} onClick={() => setConfirm('rollback')}>
          <RotateCcw size={12} /> Rollback last (1)
        </button>
        <button className="btn btn-primary h-7 px-2" disabled={busy || !configured || readOnly} title={writeTitle} onClick={() => setConfirm('update')}>
          <Play size={12} /> Run update
        </button>
        {busy && (
          <button className="btn h-7 px-2 text-[#FCA5A5]" onClick={() => void liquibaseApi.cancel()} title="Stop the running Liquibase process">
            <Square size={11} /> Stop
          </button>
        )}
      </div>

      {error && (
        <div className="p-3">
          <ErrorBanner>{error}</ErrorBanner>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {!configured ? (
          <EmptyState icon={<History size={18} />} title="Point to your changelog">
            Set the folder (the same search path your pipeline uses) and the master changelog in Project, then run Check status.
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState icon={<History size={18} />} title={state?.exists ? 'No changesets applied' : 'Liquibase has not run on this database'}>
            {state?.pending ? 'Status found nothing pending.' : 'Check status lists the pending changesets; Run update applies them.'}
          </EmptyState>
        ) : (
          <table className="w-full table-fixed border-separate border-spacing-0 text-left font-mono text-[11px]">
            <thead className="sticky top-0 z-10 bg-surface text-faint">
              <tr>
                <th className="w-[92px] border-b border-line px-2 py-1.5 font-normal">Status</th>
                <th className="w-[44px] border-b border-line px-2 py-1.5 font-normal">#</th>
                <th className="border-b border-line px-2 py-1.5 font-normal">Changeset</th>
                <th className="w-[96px] border-b border-line px-2 py-1.5 font-normal">Author</th>
                <th className="w-[30%] border-b border-line px-2 py-1.5 font-normal">File</th>
                <th className="w-[176px] border-b border-line px-2 py-1.5 font-normal">Executed</th>
                <th className="w-[72px] border-b border-line px-2 py-1.5 font-normal">MD5</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="hover:bg-raised">
                  <td className="border-b border-[rgba(255,255,255,0.04)] px-2 py-1">
                    <Pill tone={row.status === 'PENDING' ? 'warn' : (EXEC_TONE[row.status] ?? 'neutral')}>{row.status}</Pill>
                  </td>
                  <td className="border-b border-[rgba(255,255,255,0.04)] px-2 py-1 text-ghost">{row.order ?? ''}</td>
                  <td className="truncate border-b border-[rgba(255,255,255,0.04)] px-2 py-1 text-fg" title={row.id}>
                    {row.id}
                    {row.tag && (
                      <span className="ml-1.5">
                        <Pill tone="act">tag {row.tag}</Pill>
                      </span>
                    )}
                  </td>
                  <td className="truncate border-b border-[rgba(255,255,255,0.04)] px-2 py-1 text-muted">{row.author}</td>
                  <td className="truncate border-b border-[rgba(255,255,255,0.04)] px-2 py-1 text-muted" title={row.file}>{row.file}</td>
                  <td className="whitespace-nowrap border-b border-[rgba(255,255,255,0.04)] px-2 py-1 text-muted">{row.executed ? formatDateTime(row.executed) : '—'}</td>
                  <td className="truncate border-b border-[rgba(255,255,255,0.04)] px-2 py-1 text-ghost" title={row.md5 ?? undefined}>{row.md5 ? row.md5.slice(0, 8) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex h-[38%] min-h-[160px] flex-col border-t border-line bg-[#06080B]">
        <div className="flex items-center gap-2 border-b border-line px-3 py-1.5">
          <span className="label">Console</span>
          {running ? (
            <span className="flex items-center gap-1 text-[10px] text-[#93C5FD]">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-act" /> {COMMAND_LABEL[running.command]}
            </span>
          ) : state?.run && state.run.connectionId === connectionId && state.run.database === database ? (
            <span className={cx('flex items-center gap-1 text-[10px]', state.run.status === 'succeeded' ? 'text-ok' : 'text-[#FCA5A5]')}>
              <CheckCircle2 size={10} /> {COMMAND_LABEL[state.run.command]} · exit {state.run.exitCode ?? '—'}
            </span>
          ) : null}
          <span className="flex-1" />
          {pendingCount > 0 && <Pill tone="warn">{pendingCount} pending</Pill>}
          <button className="icon-btn h-6 w-6" onClick={() => void copyText(lines.join('\n'), `${lines.length} lines copied`)} disabled={!lines.length} title="Copy output" aria-label="Copy output">
            <Copy size={11} />
          </button>
        </div>
        <div ref={consoleRef} className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-[11px] leading-[17px]">
          {lines.length === 0 ? (
            <p className="text-faint">Liquibase output appears here, live.</p>
          ) : (
            lines.map((line, index) => (
              <div key={index} className={cx('whitespace-pre-wrap break-all', lineTone(line))}>
                {line}
              </div>
            ))
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === 'update' ? 'Run update' : confirm === 'rollback' ? 'Rollback last changeset' : 'Release lock'}
        confirmLabel={confirm === 'update' ? 'Run update' : confirm === 'rollback' ? 'Rollback 1' : 'Release lock'}
        tone={confirm === 'update' ? 'primary' : 'danger'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => confirm && void execute(confirm)}
      >
        {confirm === 'update'
          ? `Apply ${pendingCount ? `the ${pendingCount} pending changeset(s)` : 'every pending changeset'} to ${database}?`
          : confirm === 'rollback'
            ? `Roll back ${state?.rows[0] ? `${state.rows[0].id} (${state.rows[0].filename})` : 'the last changeset'} on ${database}? It runs the changeset's rollback block.`
            : `Release the Liquibase lock on ${database}${state?.lock.lockedBy ? ` held by ${state.lock.lockedBy}` : ''}? Do it only if no other Liquibase is running against it.`}
      </ConfirmDialog>
    </div>
  )
}
