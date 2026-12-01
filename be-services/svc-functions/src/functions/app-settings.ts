import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type SettingSource = 'default' | 'identity' | 'local.settings' | 'override';

export interface EffectiveSetting {
  name: string;
  value: string;
  source: SettingSource;
  /** Sources this value hides (e.g. an override over local.settings.json). */
  shadows: SettingSource[];
  /** Key Vault reference: the value is resolved when the app starts. */
  keyVault?: { secret: string; version?: string };
}

export interface LocalSettingsFile {
  path: string;
  exists: boolean;
  values: Record<string, string>;
  error?: string;
}

/** local.settings.json of the project (the file the developer edits, not the copy in the Maven staging folder). */
export function readLocalSettings(projectPath: string): LocalSettingsFile {
  const path = join(projectPath, 'local.settings.json');
  if (!existsSync(path)) return { path, exists: false, values: {} };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '')) as { Values?: Record<string, unknown> };
    const values = Object.fromEntries(Object.entries(parsed.Values ?? {}).map(([key, value]) => [key, value === null || value === undefined ? '' : String(value)]));
    return { path, exists: true, values };
  } catch (error) {
    return { path, exists: true, values: {}, error: `local.settings.json is not valid JSON: ${(error as Error).message}` };
  }
}

/**
 * App Service Key Vault reference syntax:
 *   @Microsoft.KeyVault(SecretUri=https://<vault>.vault.azure.net/secrets/<name>[/<version>])
 *   @Microsoft.KeyVault(VaultName=<vault>;SecretName=<name>[;SecretVersion=<version>])
 * Locally the vault name/host is ignored: the secret comes from Buswatch Key Vault.
 */
export function parseKeyVaultReference(value: string): { secret: string; version?: string } | undefined {
  const match = /^@Microsoft\.KeyVault\((.*)\)\s*$/i.exec(value.trim());
  if (!match) return undefined;
  const body = match[1];
  const uri = /SecretUri=([^;]+)/i.exec(body)?.[1];
  if (uri) {
    const parts = /\/secrets\/([^/?#]+)(?:\/([^/?#]+))?/i.exec(uri);
    return parts ? { secret: decodeURIComponent(parts[1]), version: parts[2] || undefined } : undefined;
  }
  const secret = /SecretName=([^;]+)/i.exec(body)?.[1]?.trim();
  if (!secret) return undefined;
  const version = /SecretVersion=([^;]+)/i.exec(body)?.[1]?.trim();
  return { secret, version: version || undefined };
}

/**
 * The variables the host gets, from lowest to highest precedence:
 *   Buswatch defaults < managed identity / local CA < local.settings.json < overrides set in Buswatch.
 * Every one of them is passed as a process variable. Core Tools skips local.settings.json keys that are
 * already in the environment, so this order is the one that actually applies (and edits to the project's
 * local.settings.json apply without rebuilding the Maven staging copy).
 */
export function effectiveSettings(layers: Record<SettingSource, Record<string, string>>): EffectiveSetting[] {
  const order: SettingSource[] = ['default', 'identity', 'local.settings', 'override'];
  const result = new Map<string, EffectiveSetting>();
  for (const source of order) {
    for (const [name, value] of Object.entries(layers[source])) {
      const previous = result.get(name);
      result.set(name, { name, value, source, shadows: previous ? [...previous.shadows, previous.source] : [], keyVault: parseKeyVaultReference(value) });
    }
  }
  return [...result.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Resolves Key Vault references through Buswatch Key Vault; unresolved ones keep the reference text, as in Azure. */
export async function resolveKeyVault(settings: EffectiveSetting[], vaultUrl: string): Promise<{ env: Record<string, string>; notes: string[] }> {
  const env: Record<string, string> = {};
  const notes: string[] = [];
  const base = vaultUrl.replace(/\/+$/, '');
  for (const setting of settings) {
    env[setting.name] = setting.value;
    if (!setting.keyVault) continue;
    const { secret, version } = setting.keyVault;
    try {
      const response = await fetch(`${base}/kv/secrets/${encodeURIComponent(secret)}${version ? `/${encodeURIComponent(version)}` : ''}`, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error(`Key Vault answered ${response.status}`);
      env[setting.name] = ((await response.json()) as { value: string }).value;
      notes.push(`${setting.name} ← Key Vault secret ${secret}${version ? `/${version}` : ''}`);
    } catch (error) {
      notes.push(`${setting.name}: Key Vault reference not resolved (${(error as Error).message}); the app gets the reference text, as App Service does`);
    }
  }
  return { env, notes };
}
