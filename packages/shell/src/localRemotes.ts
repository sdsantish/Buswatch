import type { ComponentType } from 'react'
import type { BuswatchRemoteProps, RemoteId } from '@buswatch/shared-sdk'

type RemoteModule = { default: ComponentType<BuswatchRemoteProps> }

/**
 * Modo local (por defecto en pnpm dev): cada módulo es un paquete del workspace importado de forma
 * diferida dentro del único servidor Vite del shell. Cada import genera su propio chunk, así que
 * solo se descarga el módulo que se abre. En modo federado este mapa no se usa.
 */
export const LOCAL_REMOTES: Record<RemoteId, () => Promise<RemoteModule>> = {
  'service-bus': () => import('@buswatch/mfe-service-bus/App'),
  storage: () => import('@buswatch/mfe-storage/App'),
  functions: () => import('@buswatch/mfe-functions/App'),
  telemetry: () => import('@buswatch/mfe-telemetry/App'),
  gateway: () => import('@buswatch/mfe-gateway/App'),
  vault: () => import('@buswatch/mfe-vault/App'),
  postgres: () => import('@buswatch/mfe-postgres/App'),
  sandbox: () => import('@buswatch/mfe-sandbox/App'),
  infra: () => import('@buswatch/mfe-infra/App'),
  'container-apps': () => import('@buswatch/mfe-container-apps/App'),
}
