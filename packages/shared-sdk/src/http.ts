/**
 * Readable errors for requests from the browser to the Buswatch backend (through the Vite proxy or
 * the edge) and to the emulators. The message says what failed, where, and what to do next, instead
 * of a bare "Request failed (502)".
 */

export type ApiErrorKind =
  /** The browser never got a response: the dev server or edge is down, or the network dropped. */
  | 'unreachable'
  /** The proxy answered for the backend: the backend is down, restarting or too slow (502/503/504). */
  | 'backend-unavailable'
  /** The backend answered with an error of its own. */
  | 'server'
  /** The request was rejected (4xx). */
  | 'client'

export class ApiError extends Error {
  readonly status: number | undefined
  readonly kind: ApiErrorKind
  readonly method: string
  readonly path: string

  constructor(message: string, options: { status?: number; kind: ApiErrorKind; method: string; path: string; cause?: unknown }) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'ApiError'
    this.status = options.status
    this.kind = options.kind
    this.method = options.method
    this.path = options.path
  }
}

const GATEWAY_STATUSES = new Set([502, 503, 504])

const STATUS_HINTS: Record<number, string> = {
  400: 'The request was rejected as invalid.',
  401: 'Authentication is required.',
  403: 'Access is denied.',
  404: 'The resource or route does not exist.',
  405: 'The method is not allowed on this route.',
  408: 'The request timed out.',
  409: 'The resource is in a conflicting state.',
  413: 'The request body is too large.',
  415: 'The content type is not supported.',
  422: 'The request could not be processed.',
  429: 'Too many requests. Wait a moment and retry.',
  500: 'The backend hit an unexpected error. Check the backend console.',
}

/** "GET /api/postgres/connections" without the query string, to keep messages short. */
function target(method: string, path: string): string {
  const [pathname] = path.split('?')
  return `${method.toUpperCase()} ${pathname}`
}

function statusLabel(status: number, statusText: string): string {
  return statusText ? `${status} ${statusText}` : String(status)
}

/** Message from a JSON error body (`{ message }` from NestJS, `{ error }`, RFC 9457 `{ title, detail }`). */
function bodyMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined
  const record = body as Record<string, unknown>
  const message = record.message ?? record.detail ?? record.error ?? record.title
  if (Array.isArray(message)) return message.filter((item) => typeof item === 'string').join(', ') || undefined
  return typeof message === 'string' && message.trim() ? message : undefined
}

/** Error for a fetch that rejected before any response arrived. */
export function networkFailure(method: string, path: string, cause: unknown): ApiError {
  const aborted = cause instanceof DOMException && cause.name === 'AbortError'
  if (aborted) return new ApiError(`${target(method, path)} was cancelled.`, { kind: 'unreachable', method, path, cause })
  return new ApiError(
    `Cannot reach Buswatch (${target(method, path)}): the browser got no response. ` +
      'Check that pnpm dev is still running and reload the page.',
    { kind: 'unreachable', method, path, cause },
  )
}

/** Error for a response that is not ok, with the backend's own message when it sent one. */
export async function responseFailure(response: Response, method: string, path: string): Promise<ApiError> {
  const status = response.status
  const label = statusLabel(status, response.statusText)
  const text = await response.text().catch(() => '')
  let parsed: unknown
  try {
    parsed = text ? JSON.parse(text) : undefined
  } catch {
    parsed = undefined
  }
  const fromBody = bodyMessage(parsed)

  // A 502/503/504 without a JSON body comes from the proxy (Vite or the edge), not from Buswatch:
  // the backend is down, still starting or restarting after a file change.
  if (GATEWAY_STATUSES.has(status) && !fromBody) {
    const reason =
      status === 504
        ? 'the Buswatch backend took too long to answer'
        : 'the Buswatch backend is not responding (down, starting, or restarting after a code change)'
    return new ApiError(`${target(method, path)} failed with ${label}: ${reason}. Retry in a few seconds; if it persists, check the backend console.`, {
      status,
      kind: 'backend-unavailable',
      method,
      path,
    })
  }

  const kind: ApiErrorKind = status >= 500 ? 'server' : 'client'
  // NestJS hides unhandled exceptions behind a generic message: say where it happened instead.
  if (fromBody && fromBody !== 'Internal server error') return new ApiError(fromBody, { status, kind, method, path })
  const hint = STATUS_HINTS[status] ?? (status >= 500 ? 'The backend reported an error.' : 'The request was rejected.')
  return new ApiError(`${target(method, path)} failed with ${label}. ${hint}`, { status, kind, method, path })
}
