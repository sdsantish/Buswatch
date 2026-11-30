import { defineConfig } from 'vite'
import { defineRemoteConfig } from '@buswatch/shared-sdk/vite'

export default defineConfig(defineRemoteConfig({ id: 'postgres' }))
