import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resuelve los alias @buswatch/* declarados en tsconfig.json (soporte nativo de Vite 8).
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/src/**/*.spec.ts'],
  },
});
