import { BadRequestException, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { plainToInstance, type ClassConstructor } from 'class-transformer';
import { validate } from 'class-validator';
import { RealtimeService } from '../realtime/realtime.service.js';
import type { Room } from '../realtime/rooms.js';
import { ConfigStore } from './config-store.js';

export interface HotConfigSnapshot<T> {
  module: string;
  config: T;
  /** 'file' si hay configuración guardada; 'defaults' si sale del entorno. */
  source: 'file' | 'defaults';
  file: string;
  updatedAt?: string;
  defaults: T;
}

/**
 * Configuración en caliente de un módulo (Zero-Rebuild).
 *
 * - Valores por defecto desde variables de entorno; lo guardado en .buswatch-data/<modulo>.config.json
 *   tiene prioridad.
 * - update() valida con el DTO de class-validator, escribe el archivo de forma atómica y llama a
 *   onConfigReload(next, previous) para recrear clientes y pools sin reiniciar el proceso.
 * - Si onConfigReload falla, el archivo y la configuración vuelven al estado anterior.
 * - El arranque usa el mismo hook (previous = undefined): un solo camino para crear los clientes.
 */
export abstract class HotConfigService<T extends object> implements OnModuleInit, OnModuleDestroy {
  protected readonly logger: Logger;
  private active!: T;
  private source: 'file' | 'defaults' = 'defaults';
  private updatedAt?: string;
  private queue: Promise<unknown> = Promise.resolve();

  protected constructor(
    /** Nombre del archivo y del endpoint: <module>.config.json, /api/<module>/config. */
    readonly module: string,
    /** Sala del Hub donde se anuncia cada recarga. */
    protected readonly room: Room,
    private readonly dto: ClassConstructor<object>,
    protected readonly store: ConfigStore,
    protected readonly realtime: RealtimeService,
  ) {
    this.logger = new Logger(`HotConfig:${module}`);
  }

  /** Configuración inicial cuando no hay nada guardado (normalmente, desde process.env). */
  protected abstract defaults(): T;

  /** Recrea clientes, pools o conexiones para la nueva configuración. previous es undefined en el arranque. */
  protected abstract onConfigReload(next: T, previous: T | undefined): Promise<void>;

  /** Libera los recursos al apagar el proceso. */
  protected abstract dispose(): Promise<void>;

  async onModuleInit(): Promise<void> {
    const saved = await this.store.read<T>(this.module);
    this.active = { ...this.defaults(), ...(saved?.value ?? {}) };
    this.source = saved ? 'file' : 'defaults';
    this.updatedAt = saved?.updatedAt;
    try {
      await this.onConfigReload(this.active, undefined);
    } catch (error) {
      // El proceso arranca igual: la UI puede corregir la configuración en caliente.
      this.logger.error(`Initial configuration failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.dispose();
  }

  get config(): Readonly<T> {
    return this.active;
  }

  snapshot(): HotConfigSnapshot<T> {
    return {
      module: this.module,
      config: this.active,
      source: this.source,
      file: this.store.fileFor(this.module),
      updatedAt: this.updatedAt,
      defaults: this.defaults(),
    };
  }

  /** Aplica cambios parciales. Las actualizaciones se serializan para no pisarse entre sí. */
  update(patch: Partial<T>): Promise<HotConfigSnapshot<T>> {
    const run = this.queue.then(() => this.apply({ ...this.active, ...patch }, 'file'));
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Borra el archivo y vuelve a los valores por defecto. */
  reset(): Promise<HotConfigSnapshot<T>> {
    const run = this.queue.then(() => this.apply(this.defaults(), 'defaults'));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async apply(next: T, source: 'file' | 'defaults'): Promise<HotConfigSnapshot<T>> {
    await this.validate(next);
    const previous = this.active;
    const previousSource = this.source;
    const previousSaved = previousSource === 'file' ? previous : null;

    if (source === 'file') this.updatedAt = await this.store.write(this.module, next);
    else {
      await this.store.remove(this.module);
      this.updatedAt = undefined;
    }
    this.active = next;
    this.source = source;

    try {
      await this.onConfigReload(next, previous);
    } catch (error) {
      // Rollback: archivo, estado y clientes vuelven a la configuración anterior.
      this.active = previous;
      this.source = previousSource;
      if (previousSaved) this.updatedAt = await this.store.write(this.module, previousSaved);
      else await this.store.remove(this.module);
      await this.onConfigReload(previous, next).catch((rollbackError: unknown) =>
        this.logger.error(`Rollback reload failed: ${String(rollbackError)}`),
      );
      throw new BadRequestException(
        `Configuration rejected, previous one restored: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    this.logger.log(`Reloaded (${source})`);
    this.realtime.emit(this.room, 'config:reloaded', { module: this.module, source, updatedAt: this.updatedAt });
    return this.snapshot();
  }

  private async validate(candidate: T): Promise<void> {
    const instance = plainToInstance(this.dto, candidate);
    const errors = await validate(instance, { whitelist: true, forbidNonWhitelisted: true });
    if (errors.length) {
      throw new BadRequestException(
        errors.flatMap((error) => Object.values(error.constraints ?? { [error.property]: `${error.property} is invalid` })),
      );
    }
  }
}
