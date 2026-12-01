/**
 * Generadores de configuración local a partir de los items efectivos de un label. Solo exportan lo
 * habilitado: un secreto deshabilitado no debe llegar a la app (igual que en Key Vault).
 */

export interface ExportItem {
  kind: 'secret' | 'flag';
  key: string;
  value?: string;
  enabled: boolean;
}

export type ExportFormat = 'env' | 'local.settings.json' | 'yaml';

export const EXPORT_FORMATS: Record<ExportFormat, { fileName: string; contentType: string }> = {
  env: { fileName: '.env', contentType: 'text/plain; charset=utf-8' },
  'local.settings.json': { fileName: 'local.settings.json', contentType: 'application/json; charset=utf-8' },
  yaml: { fileName: 'application-local.yml', contentType: 'application/yaml; charset=utf-8' },
};

/** Database--ConnectionString o Database:ConnectionString -> ['Database', 'ConnectionString']. */
export function segments(key: string): string[] {
  return key.split(/--|:/).filter(Boolean);
}

/** ConnectionString -> CONNECTION_STRING; api.baseUrl -> API_BASE_URL. */
export function snake(segment: string): string {
  return segment
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase();
}

/** Jerarquía con "__" (convención de .NET, Spring relaxed binding y Azure Functions). */
export function envName(key: string): string {
  return segments(key).map(snake).join('__');
}

function flagEntries(items: ExportItem[]): Array<[string, boolean]> {
  return items.filter((item) => item.kind === 'flag').map((item) => [item.key, item.enabled]);
}

function secretEntries(items: ExportItem[]): ExportItem[] {
  return items.filter((item) => item.kind === 'secret' && item.enabled);
}

function envValue(value: string): string {
  if (/^[A-Za-z0-9_./:@+-]*$/.test(value)) return value;
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}

export function toEnv(items: ExportItem[], header: string): string {
  const lines = [`# ${header}`];
  for (const item of secretEntries(items)) lines.push(`${envName(item.key)}=${envValue(item.value ?? '')}`);
  const flags = flagEntries(items);
  if (flags.length) {
    lines.push('', '# Feature flags (Microsoft.FeatureManagement: FeatureManagement:<name>)');
    for (const [name, enabled] of flags) lines.push(`FEATURE_MANAGEMENT__${snake(name)}=${enabled}`);
  }
  return `${lines.join('\n')}\n`;
}

/** Azure Functions: Values es plano y con "__" como separador (":" no funciona en Linux). */
export function toLocalSettings(items: ExportItem[]): string {
  const values: Record<string, string> = {};
  for (const item of secretEntries(items)) values[segments(item.key).join('__')] = item.value ?? '';
  for (const [name, enabled] of flagEntries(items)) values[`FeatureManagement__${name}`] = String(enabled);
  return `${JSON.stringify({ IsEncrypted: false, Values: values }, null, 2)}\n`;
}

type Tree = { [key: string]: Tree | string | boolean };

function yamlScalar(value: string | boolean): string {
  if (typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

function yamlKey(key: string): string {
  return /^[A-Za-z0-9_.-]+$/.test(key) ? key : JSON.stringify(key);
}

function render(tree: Tree, depth: number, lines: string[]) {
  for (const [key, value] of Object.entries(tree)) {
    const pad = '  '.repeat(depth);
    if (typeof value === 'object') {
      lines.push(`${pad}${yamlKey(key)}:`);
      render(value, depth + 1, lines);
    } else {
      lines.push(`${pad}${yamlKey(key)}: ${yamlScalar(value)}`);
    }
  }
}

/** YAML jerárquico ("--" y ":" son niveles); si una clave es hoja y rama a la vez, se informa. */
export function toYaml(items: ExportItem[], header: string): string {
  const tree: Tree = {};
  const conflicts: string[] = [];
  const insert = (path: string[], value: string | boolean, original: string) => {
    let node = tree;
    for (const [index, part] of path.entries()) {
      const last = index === path.length - 1;
      const existing = node[part];
      if (last) {
        if (existing !== undefined && typeof existing === 'object') return conflicts.push(original);
        node[part] = value;
      } else {
        if (existing !== undefined && typeof existing !== 'object') return conflicts.push(original);
        node[part] ??= {};
        node = node[part] as Tree;
      }
    }
  };
  for (const item of secretEntries(items)) insert(segments(item.key), item.value ?? '', item.key);
  for (const [name, enabled] of flagEntries(items)) insert(['feature-management', name], enabled, name);
  const lines = [`# ${header}`];
  for (const key of conflicts) lines.push(`# skipped ${key}: it is both a value and a section`);
  render(tree, 0, lines);
  return `${lines.join('\n')}\n`;
}

export function generate(format: ExportFormat, items: ExportItem[], header: string): string {
  if (format === 'env') return toEnv(items, header);
  if (format === 'local.settings.json') return toLocalSettings(items);
  return toYaml(items, header);
}
