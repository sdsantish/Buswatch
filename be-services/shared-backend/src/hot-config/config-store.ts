import { Injectable, Logger } from '@nestjs/common';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

/**
 * Directorio de datos: BUSWATCH_DATA_DIR, o .buswatch-data en la raíz de azure-local (el padre de
 * be-services cuando el proceso arranca desde ahí).
 */
export function resolveDataDir(): string {
  if (process.env.BUSWATCH_DATA_DIR) return resolve(process.env.BUSWATCH_DATA_DIR);
  const cwd = process.cwd();
  return basename(cwd) === 'be-services' ? resolve(cwd, '..', '.buswatch-data') : resolve(cwd, '.buswatch-data');
}

/** Persistencia de la configuración de cada módulo en <dataDir>/<modulo>.config.json. */
@Injectable()
export class ConfigStore {
  private readonly logger = new Logger(ConfigStore.name);
  readonly dataDir = resolveDataDir();

  fileFor(module: string): string {
    return join(this.dataDir, `${module}.config.json`);
  }

  async read<T>(module: string): Promise<{ value: Partial<T>; updatedAt?: string } | null> {
    try {
      const file = this.fileFor(module);
      const [raw, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
      return { value: JSON.parse(raw) as Partial<T>, updatedAt: info.mtime.toISOString() };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      this.logger.error(`Ignoring unreadable ${this.fileFor(module)}: ${String(error)}`);
      return null;
    }
  }

  /** Escritura atómica: archivo temporal en el mismo directorio + rename. */
  async write(module: string, value: unknown): Promise<string> {
    await mkdir(this.dataDir, { recursive: true });
    const file = this.fileFor(module);
    const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await rename(temp, file);
    return new Date().toISOString();
  }

  async remove(module: string): Promise<void> {
    await rm(this.fileFor(module), { force: true });
  }
}
