import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import federation from '@module-federation/vite'

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'mfe-gateway',
      filename: 'remoteEntry.js',
      exposes: { './App': './src/App' },
      shared: {
        react: { singleton: true, requiredVersion: false },
        'react-dom': { singleton: true, requiredVersion: false },
        '@buswatch/shared-sdk': { singleton: true, requiredVersion: false },
      },
    }),
  ],
  server: { port: 5185 },
  build: { target: 'esnext' },
})
