// Compila cada aplicación del monorepo Nest por separado (despliegues independientes).
import { execSync } from 'node:child_process';

for (const app of [
  'api-gateway',
  'svc-service-bus',
  'svc-storage',
  'svc-functions',
  'svc-telemetry',
  'svc-gateway',
  'svc-vault',
  'svc-postgres',
  'svc-sandbox',
  'svc-infra',
  'svc-container-apps',
]) {
  console.log(`\n[build] ${app}`);
  execSync(`nest build ${app}`, { stdio: 'inherit', shell: true });
}
