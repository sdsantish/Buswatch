import buswatchPreset, { buswatchContent } from '@buswatch/shared-sdk/tailwind-preset'

/** @type {import('tailwindcss').Config} */
export default {
  presets: [buswatchPreset],
  // En modo bundled (por defecto) el shell compila el index.css de cada remote con esta configuración:
  // sin sus fuentes, Tailwind purgaría las clases que solo usan los módulos.
  content: ['./index.html', './src/**/*.{ts,tsx}', '../mfe-*/src/**/*.{ts,tsx}', ...buswatchContent],
}
