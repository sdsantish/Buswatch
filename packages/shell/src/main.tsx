import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { REMOTE_OVERRIDES_KEY, readStored } from '@buswatch/shared-sdk'
import './index.css'
import { loadDeploymentConfig, registerAll, type RemoteOverrides } from './remotes'
import App from './App'

// Las URLs de los remotes se resuelven en runtime (override del usuario > remotes.config.json >
// puerto de desarrollo), así un mismo build del shell sirve para cualquier despliegue.
await loadDeploymentConfig()
registerAll(readStored<RemoteOverrides>(REMOTE_OVERRIDES_KEY, {}))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
