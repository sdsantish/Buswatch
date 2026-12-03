// Configuración de Vite + Module Federation compartida por el shell y los remotes.
// Es JS plano (no TS) porque Node lo carga directamente al leer cada vite.config.ts.
import react from '@vitejs/plugin-react'
import { federation } from '@module-federation/vite'
import remotes from './remotes.json' with { type: 'json' }

const REACT_RANGE = '^19.3.1'

/** Dependencias compartidas como singleton entre el shell y todos los remotes. */
export const sharedDependencies = {
  react: { singleton: true, requiredVersion: REACT_RANGE },
  'react-dom': { singleton: true, requiredVersion: REACT_RANGE },
  '@buswatch/shared-sdk': { singleton: true, requiredVersion: '^0.1.0' },
}

/** Proxy de /api y /socket.io hacia el backend (BACKEND_URL, por defecto el api-gateway en localhost:4000). */
export function apiProxy() {
  const target = process.env.BACKEND_URL ?? 'http://localhost:4000'
  return {
    '/api': { target, changeOrigin: true },
    '/socket.io': { target, ws: true, changeOrigin: true },
  }
}

/** @param {string} id */
export function getRemoteDefinition(id) {
  const remote = remotes.find((item) => item.id === id)
  if (!remote) throw new Error(`Unknown Buswatch remote "${id}". Known: ${remotes.map((item) => item.id).join(', ')}`)
  return remote
}

/**
 * Remote de Module Federation: expone ./App en su puerto asignado.
 * BUSWATCH_PUBLIC_PATH fija dónde se servirá el bundle (p. ej. /remotes/service-bus/ detrás de
 * nginx); por defecto, su propio origen de desarrollo, para que los assets resuelvan contra el
 * remote y no contra el shell que lo monta.
 * @param {{ id: string, exposes?: Record<string, string> }} options
 */
export function defineRemoteConfig({ id, exposes = { './App': './src/App.tsx' } }) {
  const remote = getRemoteDefinition(id)
  const origin = `http://localhost:${remote.port}`
  return {
    base: process.env.BUSWATCH_PUBLIC_PATH ?? `${origin}/`,
    plugins: [
      react(),
      federation({
        name: remote.federationName,
        filename: 'remoteEntry.js',
        exposes,
        shared: sharedDependencies,
        dts: false,
        manifest: true,
      }),
    ],
    server: { port: remote.port, strictPort: true, host: '0.0.0.0', origin, cors: true, proxy: apiProxy() },
    preview: { port: remote.port, strictPort: true, host: '0.0.0.0', cors: true, proxy: apiProxy() },
    build: { target: 'esnext', outDir: 'dist', emptyOutDir: true },
  }
}

/** true cuando el shell carga los módulos por Module Federation (pnpm dev:federated / build federado). */
export function isFederated() {
  return process.env.BUSWATCH_FEDERATED === 'true'
}

/**
 * Host. Por defecto (modo local) los 9 módulos se importan como paquetes del workspace dentro del
 * único servidor Vite del shell: pnpm dev levanta solo el shell (:5173) y el api-gateway (:4000).
 * Con BUSWATCH_FEDERATED=true los remotes se registran en runtime por Module Federation.
 */
export function defineShellConfig({ port = 5173 } = {}) {
  const federated = isFederated()
  return {
    base: process.env.BUSWATCH_PUBLIC_PATH ?? '/',
    define: { 'import.meta.env.VITE_BUSWATCH_FEDERATED': JSON.stringify(String(federated)) },
    resolve: { dedupe: ['react', 'react-dom', '@buswatch/shared-sdk'] },
    plugins: [
      react(),
      ...(federated ? [federation({ name: 'buswatch_shell', remotes: {}, shared: sharedDependencies, dts: false })] : []),
    ],
    server: { port, strictPort: true, host: '0.0.0.0', proxy: apiProxy() },
    preview: { port, strictPort: true, host: '0.0.0.0', proxy: apiProxy() },
    build: { target: 'esnext', outDir: 'dist', emptyOutDir: true },
  }
}
