import buswatchPreset, { buswatchContent } from '@buswatch/shared-sdk/tailwind-preset'

/** @type {import('tailwindcss').Config} */
export default {
  presets: [buswatchPreset],
  content: ['./index.html', './src/**/*.{ts,tsx}', ...buswatchContent],
}
