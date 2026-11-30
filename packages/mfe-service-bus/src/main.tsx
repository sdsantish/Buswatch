// Entrada standalone: pnpm --filter @buswatch/mfe-service-bus dev y abrir http://localhost:<puerto>.
// El shell no usa este archivo; carga ./App por Module Federation.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createStandaloneProps } from '@buswatch/shared-sdk'
import { StandaloneHarness } from '@buswatch/shared-sdk/ui'
import './standalone.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StandaloneHarness title="Service Bus">
      <App {...createStandaloneProps('service-bus')} />
    </StandaloneHarness>
  </StrictMode>,
)
