// Compila cada aplicación del monorepo Nest por separado (despliegues independientes).
import { execSync } from 'node:child_process';

for (const app of ['api-gateway', 'svc-service-bus', 'svc-storage', 'svc-infra']) {
  console.log(`\n[build] ${app}`);
  execSync(`nest build ${app}`, { stdio: 'inherit', shell: true });
}
