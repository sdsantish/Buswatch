import React from 'react'
import ReactDOM from 'react-dom/client'
import { StandaloneHarness, createStandaloneProps } from '@buswatch/shared-sdk'
import App from './App'
import './standalone.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StandaloneHarness>
      <App {...createStandaloneProps('functions')} />
    </StandaloneHarness>
  </React.StrictMode>,
)

