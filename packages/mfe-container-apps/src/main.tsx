import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createStandaloneProps } from '@buswatch/shared-sdk'
import { StandaloneHarness } from '@buswatch/shared-sdk/ui'
import './standalone.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StandaloneHarness title="Container Apps">
      <App {...createStandaloneProps('container-apps')} />
    </StandaloneHarness>
  </StrictMode>,
)


