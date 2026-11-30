import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'mfe_telemetry',
      filename: 'remoteEntry.js',
      exposes: {
        './App': './src/App.tsx',
      },
      shared: ['react', 'react-dom', 'react-router-dom', 'zustand', '@buswatch/shared-sdk'],
    }),
  ],
  server: {
    port: 5184,
  },
  build: {
    outDir: 'dist',
    target: 'ES2020',
  },
});
