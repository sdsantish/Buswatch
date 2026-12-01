import type { UserConfig } from 'vite'

export declare const sharedDependencies: Record<string, { singleton: boolean; requiredVersion: string }>
export declare function apiProxy(): NonNullable<NonNullable<UserConfig['server']>['proxy']>
export declare function getRemoteDefinition(id: string): import('./src/types').RemoteDefinition
export declare function defineRemoteConfig(options: { id: string; exposes?: Record<string, string> }): UserConfig
export declare function defineShellConfig(options?: { port?: number }): UserConfig
export declare function isFederated(): boolean
