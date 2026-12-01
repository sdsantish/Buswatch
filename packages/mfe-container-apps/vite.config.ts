import { defineConfig } from 'vite'
import { defineRemoteConfig } from '@buswatch/shared-sdk/vite'

// Remote de Module Federation: expone ./App en el puerto asignado en shared-sdk/remotes.json.
export default defineConfig(defineRemoteConfig({ id: 'container-apps' }))
