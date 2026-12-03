// Fuente única de los design tokens de Buswatch. La usan el preset de Tailwind y el SDK (tokens.ts).

export const colors = {
  // Superficies: de la más profunda a la más elevada.
  base: '#090C10',
  surface: '#11151C',
  raised: '#161B24',
  overlay: '#1C222D',
  // Bordes hairline.
  line: 'rgba(255,255,255,0.08)',
  'line-strong': 'rgba(255,255,255,0.14)',
  // Texto.
  fg: '#E6EAF0',
  muted: '#9AA3AF',
  faint: '#6B7480',
  ghost: '#465060',
  // Semánticos.
  ok: { DEFAULT: '#10B981', soft: 'rgba(16,185,129,0.12)', line: 'rgba(16,185,129,0.35)' },
  warn: { DEFAULT: '#F59E0B', soft: 'rgba(245,158,11,0.12)', line: 'rgba(245,158,11,0.35)' },
  act: { DEFAULT: '#3B82F6', soft: 'rgba(59,130,246,0.14)', line: 'rgba(59,130,246,0.45)' },
  danger: { DEFAULT: '#EF4444', soft: 'rgba(239,68,68,0.12)', line: 'rgba(239,68,68,0.35)' },
}

export const fonts = {
  sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
  mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Consolas', 'monospace'],
}
