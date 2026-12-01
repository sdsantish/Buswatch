/** Identificadores de los microfrontends registrados en el shell. */
export type RemoteId =
  | 'service-bus'
  | 'storage'
  | 'functions'
  | 'telemetry'
  | 'gateway'
  | 'vault'
  | 'postgres'
  | 'sandbox'
  | 'infra'
  | 'container-apps'

export type RemoteCategory = 'core' | 'ops' | 'data'

export interface RemoteDefinition {
  id: RemoteId
  /** Nombre del paquete pnpm, p. ej. @buswatch/mfe-service-bus. */
  packageName: string
  /** Nombre del contenedor de Module Federation (identificador JS válido). */
  federationName: string
  route: `/${string}`
  /** Puerto del servidor de desarrollo del remote. */
  port: number
  title: string
  description: string
  category: RemoteCategory
  /** Clave de icono que el shell traduce a un componente de lucide-react. */
  icon: string
}

/** Parámetros de navegación / deep-link. Viajan en la query string de la ruta del módulo. */
export type NavigationParams = Record<string, string>

/** Contexto de rastreo global, disparado desde el Global Correlation Input u otro módulo. */
export interface TraceContext {
  /** OperationId / CorrelationId tal cual lo pegó el usuario o lo emitió un módulo. */
  correlationId: string
  source: RemoteId | 'shell'
  /** ISO-8601 del momento en que se disparó. */
  at: string
}

export type ToastKind = 'success' | 'error' | 'warning' | 'info'

export interface ToastPayload {
  kind: ToastKind
  title: string
  description?: string
  action?: { label: string; onClick: () => void }
  source?: RemoteId | 'shell'
}

/** Mapa de eventos del bus global. La clave es el nombre del evento y el valor su payload. */
export interface BuswatchEvents {
  /** Un módulo pide navegar a otro (o a sí mismo) con parámetros: cross-navigation. */
  'shell:navigate': { module: RemoteId; params?: NavigationParams; replace?: boolean }
  /** El shell informa a un módulo montado que sus parámetros de ruta cambiaron. */
  'shell:params': { module: RemoteId; params: NavigationParams }
  /** Un módulo publica su sub-ruta para el breadcrumb del header. Lista vacía = solo el módulo. */
  'shell:breadcrumb': { module: RemoteId; items: string[] }
  /** Notificación toast global. */
  'shell:toast': ToastPayload
  /** Se fijó un OperationId / CorrelationId global para rastrear entre módulos. */
  'trace:correlate': TraceContext
  /** Se limpió el rastreo global. */
  'trace:clear': { source: RemoteId | 'shell' }
  /** Se importó un workspace: los módulos deben releer su estado persistido. */
  'workspace:imported': { keys: string[] }
}

export type BuswatchEventType = keyof BuswatchEvents
export type BuswatchHandler<K extends BuswatchEventType> = (payload: BuswatchEvents[K]) => void

export interface BuswatchEventBus {
  emit<K extends BuswatchEventType>(type: K, payload: BuswatchEvents[K]): void
  /** Suscribe un handler y devuelve la función para desuscribirlo. */
  on<K extends BuswatchEventType>(type: K, handler: BuswatchHandler<K>): () => void
  /** Último payload emitido de ese tipo (útil para módulos que montan tarde). */
  last<K extends BuswatchEventType>(type: K): BuswatchEvents[K] | undefined
}

/** Props estándar que el shell entrega a cada remote (y que el modo standalone simula). */
export interface BuswatchRemoteProps {
  moduleId: RemoteId
  /** Ruta base del módulo en el shell, p. ej. /service-bus. */
  basePath: string
  /** Parámetros de deep-link actuales (query string). */
  params: NavigationParams
  /** Actualiza los parámetros del propio módulo en la URL del shell. */
  navigate: (params: NavigationParams, options?: { replace?: boolean }) => void
  bus: BuswatchEventBus
  /** Prefijo de la API backend (mismo origen; el shell y cada remote hacen proxy de /api). */
  apiBaseUrl: string
  /** Rastreo global vigente al montar; los cambios posteriores llegan por el bus. */
  trace: TraceContext | null
  /** true cuando el remote corre solo, sin shell (pnpm --filter … dev). */
  standalone: boolean
}

/** Archivo buswatch-workspace.json. */
export interface WorkspaceConfig {
  kind: 'buswatch-workspace'
  version: 1
  exportedAt: string
  /** URLs de remoteEntry sobrescritas por el usuario. */
  remotes: Partial<Record<RemoteId, { url: string }>>
  /** Estado persistido de todos los módulos: claves de localStorage con prefijo "buswatch.". */
  storage: Record<string, unknown>
}
