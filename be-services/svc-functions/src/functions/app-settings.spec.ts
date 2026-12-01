import { describe, expect, it } from 'vitest';
import { effectiveSettings, parseKeyVaultReference } from './app-settings.js';

describe('parseKeyVaultReference', () => {
  it('reads SecretUri with and without a version', () => {
    expect(parseKeyVaultReference('@Microsoft.KeyVault(SecretUri=https://kv-contoso.vault.azure.net/secrets/db-password/)')).toEqual({ secret: 'db-password', version: undefined });
    expect(parseKeyVaultReference('@Microsoft.KeyVault(SecretUri=https://kv-contoso.vault.azure.net/secrets/db-password/3)')).toEqual({ secret: 'db-password', version: '3' });
  });

  it('reads VaultName;SecretName;SecretVersion', () => {
    expect(parseKeyVaultReference('@Microsoft.KeyVault(VaultName=kv-contoso;SecretName=sb-key;SecretVersion=2)')).toEqual({ secret: 'sb-key', version: '2' });
  });

  it('ignores plain values', () => {
    expect(parseKeyVaultReference('UseDevelopmentStorage=true')).toBeUndefined();
  });
});

describe('effectiveSettings', () => {
  it('applies defaults < identity < local.settings < overrides', () => {
    const result = effectiveSettings({
      default: { AzureWebJobsStorage: 'UseDevelopmentStorage=true', FUNCTIONS_WORKER_RUNTIME: 'java' },
      identity: { IDENTITY_ENDPOINT: 'http://127.0.0.1:4000/msi/token' },
      'local.settings': { AzureWebJobsStorage: 'DefaultEndpointsProtocol=http;AccountName=x', ENVIRONMENT: 'local' },
      override: { ENVIRONMENT: 'dev' },
    });
    const byName = Object.fromEntries(result.map((item) => [item.name, item]));
    expect(byName.AzureWebJobsStorage).toMatchObject({ source: 'local.settings', shadows: ['default'] });
    expect(byName.FUNCTIONS_WORKER_RUNTIME.source).toBe('default');
    expect(byName.ENVIRONMENT).toMatchObject({ value: 'dev', source: 'override', shadows: ['local.settings'] });
    expect(byName.IDENTITY_ENDPOINT.source).toBe('identity');
  });
});
