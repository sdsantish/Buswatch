import { envName, generate, segments, toEnv, toLocalSettings, toYaml, type ExportItem } from './exporters.js';

const items: ExportItem[] = [
  { kind: 'secret', key: 'Database--ConnectionString', value: 'Host=db;Password=p@ss word', enabled: true },
  { kind: 'secret', key: 'ExternalApi:SecretKey', value: 'abc123', enabled: true },
  { kind: 'secret', key: 'Disabled--Thing', value: 'x', enabled: false },
  { kind: 'flag', key: 'NewCheckout', enabled: true },
  { kind: 'flag', key: 'BetaLedger', enabled: false },
];

describe('exporters', () => {
  it('names env vars in UPPER_SNAKE_CASE with __ for hierarchy', () => {
    expect(segments('Database--ConnectionString')).toEqual(['Database', 'ConnectionString']);
    expect(envName('Database--ConnectionString')).toBe('DATABASE__CONNECTION_STRING');
    expect(envName('ExternalApi:SecretKey')).toBe('EXTERNAL_API__SECRET_KEY');
    expect(envName('spring.datasource.url')).toBe('SPRING_DATASOURCE_URL');
  });

  it('builds a .env without disabled secrets and with quoted values', () => {
    const env = toEnv(items, 'test');
    expect(env).toContain('DATABASE__CONNECTION_STRING="Host=db;Password=p@ss word"');
    expect(env).toContain('EXTERNAL_API__SECRET_KEY=abc123');
    expect(env).not.toContain('DISABLED');
    expect(env).toContain('FEATURE_MANAGEMENT__NEW_CHECKOUT=true');
    expect(env).toContain('FEATURE_MANAGEMENT__BETA_LEDGER=false');
  });

  it('builds local.settings.json for Azure Functions', () => {
    const json = JSON.parse(toLocalSettings(items));
    expect(json).toEqual({
      IsEncrypted: false,
      Values: {
        Database__ConnectionString: 'Host=db;Password=p@ss word',
        ExternalApi__SecretKey: 'abc123',
        FeatureManagement__NewCheckout: 'true',
        FeatureManagement__BetaLedger: 'false',
      },
    });
  });

  it('builds hierarchical YAML and reports leaf/section clashes', () => {
    const yaml = toYaml([...items, { kind: 'secret', key: 'Database', value: 'clash', enabled: true }], 'test');
    expect(yaml).toContain('Database:\n  ConnectionString: "Host=db;Password=p@ss word"');
    expect(yaml).toContain('ExternalApi:\n  SecretKey: "abc123"');
    expect(yaml).toContain('feature-management:\n  NewCheckout: true\n  BetaLedger: false');
    expect(yaml).toContain('# skipped Database: it is both a value and a section');
    expect(generate('yaml', items, 'h').startsWith('# h')).toBe(true);
  });
});
