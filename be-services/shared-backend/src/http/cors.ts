/**
 * Orígenes permitidos: el shell (5173), los remotes (5181–5189) y nginx (8080), en localhost y
 * 127.0.0.1. BUSWATCH_CORS_ORIGINS agrega más, separados por coma.
 */
const PORTS = [5173, 8080, ...Array.from({ length: 9 }, (_, index) => 5181 + index)];

const allowed = new Set([
  ...PORTS.flatMap((port) => [`http://localhost:${port}`, `http://127.0.0.1:${port}`]),
  ...(process.env.BUSWATCH_CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
]);

/** Orígenes permitidos (p. ej. para configurar CORS en un emulador). */
export function allowedOrigins(): string[] {
  return [...allowed];
}

/** Callback compatible con el middleware cors de Express y con Socket.IO. */
export function corsOrigin(origin: string | undefined, callback: (error: Error | null, allow?: boolean) => void): void {
  // Sin Origin: misma máquina (curl, proxy de Vite, nginx). Se permite.
  if (!origin || allowed.has(origin)) callback(null, true);
  else callback(null, false);
}

export const corsOptions = { origin: corsOrigin, credentials: true };
