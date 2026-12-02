import { randomUUID } from 'node:crypto';

/**
 * Coincidencia de rutas mock: segmentos literales, ":param" (un segmento) y "*" (el resto).
 * Devuelve los parámetros capturados y una puntuación: más literales = más específica.
 */
export function matchPath(pattern: string, path: string): { params: Record<string, string>; score: number } | null {
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = path.split('/').filter(Boolean);
  const params: Record<string, string> = {};
  let score = 0;
  for (let index = 0; index < patternParts.length; index += 1) {
    const part = patternParts[index];
    if (part === '*') {
      params['*'] = pathParts.slice(index).map(decodeURIComponent).join('/');
      return { params, score };
    }
    const value = pathParts[index];
    if (value === undefined) return null;
    if (part.startsWith(':')) {
      params[part.slice(1)] = decodeURIComponent(value);
      score += 1;
    } else if (part === value || safeDecode(value) === part) {
      // A literal written decoded ("/keys/@alias") matches the encoded request ("/keys/%40alias").
      score += 3;
    } else {
      return null;
    }
  }
  return pathParts.length === patternParts.length ? { params, score: score + 1 } : null;
}

export interface TemplateContext {
  params: Record<string, string>;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
}

function lookup(source: unknown, path: string[]): unknown {
  let current = source;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

const UNIT_MS: Record<string, number> = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 };

export const EMPTY_CONTEXT: TemplateContext = { params: {}, query: {}, headers: {}, body: undefined };

export interface RenderOptions {
  /** Environment variables: {{name}} takes the variable's value (itself rendered, one level deep). */
  vars?: Record<string, string>;
  /** Collects the {{expressions}} left as they were (unknown variable, no request context). */
  unresolved?: Set<string>;
}

/**
 * {{name}} (environment variable), {{request.params.id}}, {{request.query.x}}, {{request.headers.x}},
 * {{request.body.a.b}}, {{uuid}}, {{now}}, {{now+5m}} / {{now-30s}} (offset in s, m, h or d), {{timestamp}}.
 */
export function renderTemplate(template: string, context: TemplateContext, options: RenderOptions = {}): string {
  return template.replace(/\{\{\s*([\w.+-]+)\s*\}\}/g, (match, expression: string) => {
    if (options.vars && Object.hasOwn(options.vars, expression)) {
      return renderTemplate(options.vars[expression], context, { unresolved: options.unresolved });
    }
    const keep = () => {
      options.unresolved?.add(expression);
      return match;
    };
    if (expression === 'uuid') return randomUUID();
    if (expression === 'now') return new Date().toISOString();
    const offset = /^now([+-])(\d+)([smhd])$/.exec(expression);
    if (offset) return new Date(Date.now() + (offset[1] === '-' ? -1 : 1) * Number(offset[2]) * UNIT_MS[offset[3]]).toISOString();
    if (expression === 'timestamp') return String(Date.now());
    const [root, section, ...rest] = expression.split('.');
    if (root !== 'request' || !section) return keep();
    const source = section === 'params' ? context.params : section === 'query' ? context.query : section === 'headers' ? context.headers : section === 'body' ? context.body : undefined;
    if (source === undefined) return keep();
    const value = rest.length ? lookup(source, section === 'headers' ? rest.map((key) => key.toLowerCase()) : rest) : source;
    if (value === undefined) return '';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  });
}

/** decodeURIComponent that leaves a malformed escape ("%zz") as it is instead of throwing. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
