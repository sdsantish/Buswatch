import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronsDownUp, ChevronsUpDown, ClipboardPaste, FolderOpen, KeyRound, Maximize2, Minimize2, Plus, Rocket, Trash2 } from 'lucide-react'
import { toast, useStoredState } from '@buswatch/shared-sdk'
import { ErrorBanner, cx } from '@buswatch/shared-sdk/ui'
import { APP_NAME, acaApi, emptyTemplate, shortRevision, type AppDetail, type EnvVar, type Environment, type ProjectInfo, type RevisionTemplate } from '../api'

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/

interface Row extends EnvVar {
  id: number
}

let rowId = 0
const toRows = (env: EnvVar[]): Row[] => env.map((item) => ({ ...item, id: ++rowId }))

/** KEY=VALUE lines (comments, "export " and quotes allowed) into env rows. */
function parseDotenv(text: string): EnvVar[] {
  const result: EnvVar[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, '')
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    let value = line.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    result.push({ name: line.slice(0, eq).trim(), value })
  }
  return result
}

export function DeployWorkbench({
  app,
  base,
  environments,
  defaultEnvironment,
  maxReplicas,
  deployLines,
  onDeployed,
}: {
  /** null = create a new Container App */
  app: AppDetail | null
  /** Template to start from: the active revision, or the one chosen with "Edit as new". */
  base: { template: RevisionTemplate; from?: string } | null
  environments: Environment[]
  defaultEnvironment: string | null
  maxReplicas: number
  deployLines: string[]
  onDeployed: (name: string) => void
}) {
  const initial = base?.template ?? emptyTemplate()
  const [name, setName] = useState('')
  const [environment, setEnvironment] = useState(defaultEnvironment ?? environments[0]?.name ?? '')
  const [replicas, setReplicas] = useState(1)
  const [source, setSource] = useState<RevisionTemplate['source']>(initial.source)
  const [image, setImage] = useState(initial.image ?? '')
  const [dockerfile, setDockerfile] = useState(initial.dockerfile ?? '')
  const [context, setContext] = useState(initial.context ?? '')
  const [ingressEnabled, setIngressEnabled] = useState(initial.ingress.enabled)
  const [external, setExternal] = useState(initial.ingress.external)
  const [targetPort, setTargetPort] = useState(String(initial.ingress.targetPort))
  const [hostPort, setHostPort] = useState(initial.ingress.hostPort ? String(initial.ingress.hostPort) : '')
  const [rows, setRows] = useState<Row[]>(toRows(initial.env))
  const [memory, setMemory] = useState(initial.resources.memoryMb ? String(initial.resources.memoryMb) : '')
  const [cpus, setCpus] = useState(initial.resources.cpus ? String(initial.resources.cpus) : '')
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [projectPath, setProjectPath] = useState(initial.project?.path ?? '')
  const [project, setProject] = useState<ProjectInfo | null>(null)
  const [detectError, setDetectError] = useState<string | null>(null)
  const [projectDockerfile, setProjectDockerfile] = useState(initial.project?.dockerfile ?? '')
  const [prebuild, setPrebuild] = useState(initial.project?.prebuild ?? '')
  const [javaHome, setJavaHome] = useState(initial.project?.javaHome ?? '')
  const [envFile, setEnvFile] = useState(initial.project?.envFile ?? '')
  const [secretsFile, setSecretsFile] = useState(initial.project?.secretsFile ?? '')
  const logRef = useRef<HTMLPreElement>(null)
  const fullLogRef = useRef<HTMLPreElement>(null)
  /** Deploy log height inside the panel; remembered per browser. */
  const [logTall, setLogTall] = useStoredState('buswatch.container-apps.deployLogTall', false)
  const [logFull, setLogFull] = useState(false)
  const firstDetection = useRef(Boolean(initial.project))

  useEffect(() => {
    if (source !== 'project') return
    setProject(null)
    setDetectError(null)
    const value = projectPath.trim()
    if (value.length < 3) return
    const timer = window.setTimeout(() => {
      acaApi
        .detect(value)
        .then((info) => {
          setProject(info)
          // Editing a revision keeps its choices; a new folder takes the detected defaults.
          if (firstDetection.current) {
            firstDetection.current = false
            return
          }
          const option = info.dockerfiles.find((item) => item.id === info.recommended) ?? info.dockerfiles[0]
          setProjectDockerfile(option?.id ?? '')
          setPrebuild(option?.prebuild ?? '')
          setJavaHome(info.javaHome ?? '')
          setEnvFile(info.envFile ?? '')
          setSecretsFile(info.secretsFile ?? '')
          if (option?.port) setTargetPort(String(option.port))
          setName((current) => current || info.name)
        })
        .catch((failure: unknown) => setDetectError(failure instanceof Error ? failure.message : String(failure)))
    }, 400)
    return () => window.clearTimeout(timer)
  }, [projectPath, source])
  const selectedOption = project?.dockerfiles.find((item) => item.id === projectDockerfile)

  const images = useQuery({ queryKey: ['aca', 'images'], queryFn: acaApi.images, staleTime: 30_000 })
  const secrets = useQuery({ queryKey: ['aca', 'secrets'], queryFn: acaApi.secrets, staleTime: 15_000, retry: false })

  useEffect(() => {
    if (!environment && environments[0]) setEnvironment(defaultEnvironment ?? environments[0].name)
  }, [environments, environment, defaultEnvironment])
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
    fullLogRef.current?.scrollTo({ top: fullLogRef.current.scrollHeight })
  }, [deployLines.length, logTall, logFull])
  useEffect(() => {
    if (!logFull) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLogFull(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [logFull])

  const errors = useMemo(() => {
    const list: string[] = []
    if (!app) {
      if (!name) list.push('Name is required')
      else if (!APP_NAME.test(name)) list.push('Name: lowercase letters, digits and "-", 2-32 characters')
      if (!environment) list.push('Choose an environment')
    }
    if (source === 'image' && !image.trim()) list.push('Image is required')
    if (source === 'project' && !projectPath.trim()) list.push('Project folder is required')
    if (source === 'project' && projectPath.trim() && !project && !detectError) list.push('Detecting the project…')
    if (source === 'project' && detectError) list.push(detectError)
    if (source === 'project' && project && !projectDockerfile) list.push('This folder has no Dockerfile: choose another source')
    if (source === 'dockerfile' && !/^([A-Za-z]:\\|\/)/.test(dockerfile.trim())) list.push('Dockerfile must be an absolute path on this machine')
    const port = Number(targetPort)
    if (ingressEnabled && (!Number.isInteger(port) || port < 1 || port > 65535)) list.push('Target port must be 1-65535')
    if (ingressEnabled && external && hostPort && !(Number(hostPort) >= 1024 && Number(hostPort) <= 65535)) list.push('Exposed host port must be 1024-65535')
    const names = new Set<string>()
    for (const row of rows) {
      if (!ENV_NAME.test(row.name)) list.push(`Invalid variable name "${row.name}"`)
      else if (names.has(row.name)) list.push(`${row.name} is defined twice`)
      names.add(row.name)
      if (row.secretRef === '') list.push(`Choose a secret for ${row.name}`)
    }
    if (memory && !(Number(memory) >= 6)) list.push('Memory must be at least 6 MB')
    if (cpus && !(Number(cpus) >= 0.05)) list.push('CPUs must be at least 0.05')
    return list
  }, [app, name, environment, source, image, dockerfile, targetPort, ingressEnabled, external, hostPort, rows, memory, cpus, projectPath, project, detectError, projectDockerfile])

  const template = (): RevisionTemplate => ({
    source,
    ...(source === 'image'
      ? { image: image.trim() }
      : source === 'project'
        ? {
            project: {
              path: project?.path ?? projectPath.trim(),
              dockerfile: projectDockerfile,
              ...(prebuild.trim() ? { prebuild: prebuild.trim() } : {}),
              ...(javaHome ? { javaHome } : {}),
              ...(envFile ? { envFile } : {}),
              ...(secretsFile ? { secretsFile } : {}),
              ...(project?.javaRelease ? { javaRelease: project.javaRelease } : initial.project?.javaRelease ? { javaRelease: initial.project.javaRelease } : {}),
            },
          }
        : { dockerfile: dockerfile.trim(), ...(context.trim() ? { context: context.trim() } : {}) }),
    env: rows.map(({ name: key, value, secretRef }) => (secretRef !== undefined ? { name: key, secretRef } : { name: key, value: value ?? '' })),
    ingress: { enabled: ingressEnabled, external, targetPort: Number(targetPort), ...(external && hostPort ? { hostPort: Number(hostPort) } : {}) },
    resources: { ...(memory ? { memoryMb: Number(memory) } : {}), ...(cpus ? { cpus: Number(cpus) } : {}) },
  })

  const submit = async () => {
    if (errors.length) return
    setBusy(true)
    try {
      if (app) {
        const revision = await acaApi.createRevision(app.name, template())
        toast.success(`Deploying ${shortRevision(revision.name)}`, { description: 'Progress streams below.' })
        onDeployed(app.name)
      } else {
        await acaApi.createApp({ name, environment, replicas, template: template() })
        toast.success(`Deploying ${name}`, { description: `${replicas} replica(s) in ${environment}` })
        onDeployed(name)
      }
    } catch (failure) {
      toast.error((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const update = (id: number, patch: Partial<EnvVar>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  const provisioning = app?.status === 'provisioning'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {base?.from && <p className="text-[10px] text-faint">Starting from {shortRevision(base.from)}. Deploying creates a new revision.</p>}

        {!app && (
          <section className="space-y-2">
            <div className="label">App</div>
            <input className="input font-mono" placeholder="payment-service" value={name} onChange={(event) => setName(event.target.value.toLowerCase())} spellCheck={false} autoFocus />
            <div className="flex gap-2">
              <select className="input flex-1" value={environment} onChange={(event) => setEnvironment(event.target.value)} aria-label="Environment">
                {environments.map((item) => (
                  <option key={item.name} value={item.name}>{item.name}</option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 text-[11px] text-muted">
                Replicas
                <input className="input h-8 w-[56px] font-mono" type="number" min={0} max={maxReplicas} value={replicas} onChange={(event) => setReplicas(Math.max(0, Math.min(maxReplicas, Number(event.target.value) || 0)))} />
              </label>
            </div>
          </section>
        )}

        <section className="space-y-2">
          <div className="label">Source</div>
          <div className="flex rounded border border-line p-0.5" role="tablist">
            {(
              [
                ['project', 'Local project'],
                ['image', 'Docker image'],
                ['dockerfile', 'Dockerfile'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={source === id} className={cx('btn btn-ghost h-7 flex-1 justify-center', source === id && 'bg-raised text-fg')} onClick={() => setSource(id)}>
                {label}
              </button>
            ))}
          </div>
          {source === 'project' ? (
            <>
              <div className="relative">
                <FolderOpen size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint" />
                <input className="input pl-7 font-mono text-[11px]" placeholder="C:\repos\my-container-app" value={projectPath} onChange={(event) => setProjectPath(event.target.value)} spellCheck={false} />
              </div>
              {detectError && <p className="text-[10px] text-[#FCA5A5]">{detectError}</p>}
              {project && (
                <>
                  <p className="text-[10px] text-ok">
                    {project.kind === 'quarkus' ? 'Quarkus' : project.kind === 'spring-boot' ? 'Spring Boot' : project.kind === 'maven' ? 'Maven' : project.kind === 'node' ? 'Node' : 'Docker'} project
                    {project.javaRelease ? ` · Java ${project.javaRelease}` : ''} · {project.dockerfiles.length} build option(s)
                  </p>
                  <label className="block space-y-1 text-[10px] text-faint">
                    Build with
                    <select
                      className="input font-mono text-[11px]"
                      value={projectDockerfile}
                      onChange={(event) => {
                        const option = project.dockerfiles.find((item) => item.id === event.target.value)
                        setProjectDockerfile(event.target.value)
                        setPrebuild(option?.prebuild ?? '')
                        if (option?.port) setTargetPort(String(option.port))
                      }}
                    >
                      {project.dockerfiles.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.label}
                          {item.id === project.recommended ? ' (recommended)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedOption?.note && <p className={cx('text-[10px]', selectedOption.id.startsWith('@') ? 'text-faint' : 'text-warn')}>{selectedOption.note}</p>}
                  <label className="block space-y-1 text-[10px] text-faint">
                    Pre-build (runs in the folder, on this machine)
                    <input className="input font-mono text-[11px]" placeholder="none" value={prebuild} onChange={(event) => setPrebuild(event.target.value)} spellCheck={false} />
                  </label>
                  {project.jdks.length > 0 && (
                    <label className="block space-y-1 text-[10px] text-faint">
                      JDK for the pre-build {project.javaRelease ? `(the pom asks for ${project.javaRelease})` : ''}
                      <select className="input font-mono text-[11px]" value={javaHome} onChange={(event) => setJavaHome(event.target.value)}>
                        <option value="">JAVA_HOME of the backend</option>
                        {project.jdks.map((jdk) => (
                          <option key={jdk.home} value={jdk.home}>
                            {jdk.version} · {jdk.home}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="block space-y-1 text-[10px] text-faint">
                    Env file (re-read on every deploy; the variables below win over it)
                    <select
                      className="input font-mono text-[11px]"
                      value={envFile}
                      onChange={(event) => {
                        const next = event.target.value
                        setEnvFile(next)
                        // The .secrets with the same name goes with it, as in the pipeline.
                        const pair = next.replace(/\.env$/, '.secrets')
                        setSecretsFile(project.envFiles.includes(pair) ? pair : '')
                      }}
                    >
                      <option value="">None</option>
                      {project.envFiles
                        .filter((item) => !item.endsWith('.secrets'))
                        .map((item) => (
                          <option key={item} value={item}>{item}</option>
                        ))}
                    </select>
                  </label>
                  <label className="block space-y-1 text-[10px] text-faint">
                    Secrets file (Key Vault references resolved from Buswatch Key Vault)
                    <select className="input font-mono text-[11px]" value={secretsFile} onChange={(event) => setSecretsFile(event.target.value)}>
                      <option value="">None</option>
                      {project.envFiles
                        .filter((item) => item.endsWith('.secrets'))
                        .map((item) => (
                          <option key={item} value={item}>{item}</option>
                        ))}
                    </select>
                  </label>
                </>
              )}
            </>
          ) : source === 'image' ? (
            <>
              <input className="input font-mono" list="aca-images" placeholder="nginx:alpine or my-service:local" value={image} onChange={(event) => setImage(event.target.value)} spellCheck={false} />
              <datalist id="aca-images">
                {(images.data ?? []).map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
              <p className="text-[10px] text-faint">{images.data ? `${images.data.length} local images suggested. Others are pulled on deploy.` : 'Images not present locally are pulled on deploy.'}</p>
            </>
          ) : (
            <>
              <input className="input font-mono" placeholder="C:\repos\my-service\Dockerfile" value={dockerfile} onChange={(event) => setDockerfile(event.target.value)} spellCheck={false} />
              <input className="input font-mono" placeholder="Build context (default: the Dockerfile's folder)" value={context} onChange={(event) => setContext(event.target.value)} spellCheck={false} />
            </>
          )}
        </section>

        <section className="space-y-2">
          <div className="label">Ingress</div>
          <label className="flex items-center gap-2 text-[11px] text-muted">
            <input type="checkbox" checked={ingressEnabled} onChange={(event) => setIngressEnabled(event.target.checked)} /> Enable ingress
          </label>
          {ingressEnabled && (
            <>
              <label className="flex items-center gap-2 text-[11px] text-muted">
                <input type="checkbox" checked={external} onChange={(event) => setExternal(event.target.checked)} /> External (reachable from this machine)
              </label>
              <div className="flex gap-2">
                <label className="flex-1 space-y-1 text-[10px] text-faint">
                  Target port
                  <input className="input font-mono" inputMode="numeric" value={targetPort} onChange={(event) => setTargetPort(event.target.value)} />
                </label>
                {external && (
                  <label className="flex-1 space-y-1 text-[10px] text-faint">
                    Exposed host port
                    <input className="input font-mono" inputMode="numeric" placeholder="auto" value={hostPort} onChange={(event) => setHostPort(event.target.value)} />
                  </label>
                )}
              </div>
              <p className="text-[10px] text-faint">{external ? 'http://localhost:<host port> balances across the replicas.' : `Only inside the environment: http://${app?.name ?? (name || '<app>')}:${targetPort || '<port>'}`}</p>
            </>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">Environment variables</span>
            <span className="flex gap-0.5">
              <button className="icon-btn h-6 w-6" onClick={() => setPasting((open) => !open)} title="Paste .env" aria-label="Paste .env">
                <ClipboardPaste size={12} />
              </button>
              <button className="icon-btn h-6 w-6" onClick={() => setRows((current) => [...current, { id: ++rowId, name: '', value: '' }])} title="Add variable" aria-label="Add variable">
                <Plus size={12} />
              </button>
            </span>
          </div>
          {pasting && (
            <div className="space-y-1.5 rounded border border-line bg-base p-2">
              <textarea className="input h-[90px] resize-none py-1.5 font-mono text-[11px]" placeholder={'KEY=value\n# comments are ignored'} value={pasted} onChange={(event) => setPasted(event.target.value)} spellCheck={false} autoFocus />
              <div className="flex justify-end gap-1">
                <button className="btn btn-ghost h-6 px-2" onClick={() => setPasting(false)}>Cancel</button>
                <button
                  className="btn btn-primary h-6 px-2"
                  onClick={() => {
                    const parsed = parseDotenv(pasted)
                    setRows((current) => {
                      const byName = new Map(current.map((row) => [row.name, row]))
                      for (const item of parsed) byName.set(item.name, { ...(byName.get(item.name) ?? { id: ++rowId }), ...item, secretRef: undefined })
                      return [...byName.values()]
                    })
                    toast.success(`${parsed.length} variable(s) added`)
                    setPasting(false)
                    setPasted('')
                  }}
                >
                  Add
                </button>
              </div>
            </div>
          )}
          {rows.length === 0 && !pasting && <p className="text-[10px] text-faint">No variables. Values can come from Key Vault secrets.</p>}
          {rows.map((row) => (
            <div key={row.id} className="flex items-center gap-1">
              <input className="input h-7 w-[38%] font-mono text-[11px]" placeholder="NAME" value={row.name} onChange={(event) => update(row.id, { name: event.target.value })} spellCheck={false} />
              {row.secretRef !== undefined ? (
                <select className="input h-7 min-w-0 flex-1 font-mono text-[11px]" value={row.secretRef} onChange={(event) => update(row.id, { secretRef: event.target.value })} aria-label={`Secret for ${row.name}`}>
                  <option value="">Choose a Key Vault secret…</option>
                  {(secrets.data ?? []).concat(row.secretRef && !(secrets.data ?? []).includes(row.secretRef) ? [row.secretRef] : []).map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
              ) : (
                <input className="input h-7 min-w-0 flex-1 font-mono text-[11px]" placeholder="value" value={row.value ?? ''} onChange={(event) => update(row.id, { value: event.target.value })} spellCheck={false} />
              )}
              <button
                className={cx('icon-btn h-7 w-7', row.secretRef !== undefined && 'text-warn')}
                onClick={() => update(row.id, row.secretRef !== undefined ? { secretRef: undefined, value: '' } : { secretRef: '', value: undefined })}
                title={row.secretRef !== undefined ? 'Use a literal value' : secrets.isError ? 'Key Vault is not reachable' : 'Take the value from a Key Vault secret'}
                aria-label="Toggle Key Vault secret"
                disabled={row.secretRef === undefined && secrets.isError}
              >
                <KeyRound size={11} />
              </button>
              <button className="icon-btn h-7 w-7" onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))} title="Remove" aria-label={`Remove ${row.name}`}>
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </section>

        <section className="space-y-2">
          <div className="label">Resource limits (optional)</div>
          <div className="flex gap-2">
            <label className="flex-1 space-y-1 text-[10px] text-faint">
              Memory (MB)
              <input className="input font-mono" inputMode="numeric" placeholder="no limit" value={memory} onChange={(event) => setMemory(event.target.value)} />
            </label>
            <label className="flex-1 space-y-1 text-[10px] text-faint">
              CPUs
              <input className="input font-mono" inputMode="decimal" placeholder="no limit" value={cpus} onChange={(event) => setCpus(event.target.value)} />
            </label>
          </div>
        </section>

        {(deployLines.length > 0 || provisioning) && (
          <section className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="label">Deploy progress</span>
              {app?.provisioning && <span className="truncate font-mono text-[10px] text-[#93C5FD]">{shortRevision(app.provisioning.revision)} · {app.provisioning.phase}</span>}
              <span className="ml-auto flex shrink-0 items-center gap-0.5">
                <button className="icon-btn h-6 w-6" onClick={() => setLogTall((current) => !current)} title={logTall ? 'Shrink log' : 'Taller log'} aria-label={logTall ? 'Shrink log' : 'Taller log'}>
                  {logTall ? <ChevronsDownUp size={12} /> : <ChevronsUpDown size={12} />}
                </button>
                <button className="icon-btn h-6 w-6" onClick={() => setLogFull(true)} title="Full screen (Esc to close)" aria-label="Open log full screen">
                  <Maximize2 size={11} />
                </button>
              </span>
            </div>
            <pre ref={logRef} className={cx('overflow-auto rounded border border-line bg-[#06080B] p-2 font-mono text-[10px] leading-[15px] text-muted', logTall ? 'h-[60vh]' : 'max-h-[220px]')}>
              <LogLines lines={deployLines} />
            </pre>
          </section>
        )}
        {logFull && createPortal(
          <div className="fixed inset-0 z-50 flex animate-fade-in flex-col bg-black/70 p-6 backdrop-blur-[2px]" onMouseDown={() => setLogFull(false)}>
            <div className="flex min-h-0 flex-1 flex-col rounded-md border border-line-strong bg-surface shadow-2xl" onMouseDown={(event) => event.stopPropagation()}>
              <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
                <span className="label">Deploy progress</span>
                <span className="truncate font-mono text-[11px] text-fg">{app?.name ?? name}</span>
                {app?.provisioning && <span className="font-mono text-[11px] text-[#93C5FD]">{shortRevision(app.provisioning.revision)} · {app.provisioning.phase}</span>}
                <span className="ml-auto font-mono text-[10px] text-ghost">{deployLines.length} lines</span>
                <button className="icon-btn h-7 w-7" onClick={() => setLogFull(false)} title="Exit full screen (Esc)" aria-label="Exit full screen">
                  <Minimize2 size={13} />
                </button>
              </header>
              <pre ref={fullLogRef} className="min-h-0 flex-1 overflow-auto bg-[#06080B] p-3 font-mono text-xs leading-[18px] text-muted">
                <LogLines lines={deployLines} />
              </pre>
            </div>
          </div>,
          document.body,
        )}
      </div>

      <footer className="space-y-2 border-t border-line p-3">
        {errors.length > 0 && (name || app) && <ErrorBanner>{errors[0]}</ErrorBanner>}
        <button className="btn btn-primary h-9 w-full justify-center" disabled={busy || errors.length > 0 || provisioning} onClick={() => void submit()}>
          <Rocket size={13} /> {app ? 'Deploy new revision' : 'Deploy Container App'}
        </button>
      </footer>
    </div>
  )
}


function LogLines({ lines }: { lines: string[] }) {
  return (
    <>
      {lines.map((line, index) => (
        <div key={index} className={cx(line.startsWith('✓') && 'text-ok', line.startsWith('✗') && 'text-[#FCA5A5]', line.startsWith('▸') && 'text-fg')}>
          {line}
        </div>
      ))}
    </>
  )
}
