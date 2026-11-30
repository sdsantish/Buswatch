import { defineConfig } from 'vite'
import { defineShellConfig } from '@buswatch/shared-sdk/vite'

// Host de Module Federation. Los remotes se registran en runtime desde src/remotes.ts.
export default defineConfig(defineShellConfig({ port: 5173 }))
