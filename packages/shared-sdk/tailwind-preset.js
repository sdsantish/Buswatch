import { fileURLToPath } from 'node:url'
import { colors, fonts } from './tokens.js'

/**
 * Preset compartido por el shell y todos los microfrontends.
 * Uso en tailwind.config.js:  presets: [buswatchPreset], content: [...tus archivos, ...buswatchContent]
 * @type {import('tailwindcss').Config}
 */
export default {
  content: [],
  theme: {
    extend: {
      colors,
      fontFamily: fonts,
      fontSize: {
        '2xs': ['10px', { lineHeight: '14px' }],
        xs: ['11px', { lineHeight: '16px' }],
        sm: ['12px', { lineHeight: '18px' }],
        base: ['13px', { lineHeight: '20px' }],
        lg: ['15px', { lineHeight: '22px' }],
        xl: ['18px', { lineHeight: '26px' }],
      },
      borderRadius: { sm: '4px', DEFAULT: '6px', md: '8px', lg: '10px' },
      keyframes: {
        arrive: { '0%': { backgroundColor: 'rgba(16,185,129,0.16)' }, '100%': { backgroundColor: 'transparent' } },
        'slide-in': { '0%': { opacity: '0', transform: 'translateX(8px)' }, '100%': { opacity: '1', transform: 'none' } },
        'fade-in': { '0%': { opacity: '0' }, '100%': { opacity: '1' } },
        'pop-in': { '0%': { opacity: '0', transform: 'translateY(-4px) scale(0.98)' }, '100%': { opacity: '1', transform: 'none' } },
        pulse: { '0%,100%': { opacity: '1' }, '50%': { opacity: '0.35' } },
      },
      animation: {
        arrive: 'arrive 1.6s ease-out',
        'slide-in': 'slide-in 160ms cubic-bezier(0.2,0,0,1)',
        'fade-in': 'fade-in 140ms ease-out',
        'pop-in': 'pop-in 140ms cubic-bezier(0.2,0,0,1)',
        pulse: 'pulse 1.8s ease-in-out infinite',
      },
    },
  },
}

/** Rutas del SDK que usan clases de Tailwind: agrégalas al "content" de cada paquete. */
export const buswatchContent = [`${fileURLToPath(new URL('./src', import.meta.url)).replace(/\\/g, '/')}/**/*.{ts,tsx}`]
