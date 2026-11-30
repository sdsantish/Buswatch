import { Body, Controller, Delete, Get, HttpCode, Inject, Post, type Type } from '@nestjs/common';
import type { HotConfigSnapshot } from './hot-config.service.js';

/** Lo que el controlador necesita de un HotConfigService (tipado estructural). */
export interface ConfigurableService {
  snapshot(): HotConfigSnapshot<object>;
  update(patch: Record<string, unknown>): Promise<HotConfigSnapshot<object>>;
  reset(): Promise<HotConfigSnapshot<object>>;
}

/**
 * Crea el controlador estándar de configuración en caliente de un módulo:
 *   GET    /<basePath>/config   configuración vigente, origen, archivo y valores por defecto
 *   POST   /<basePath>/config   cambios parciales: valida, persiste y recarga clientes en caliente
 *   DELETE /<basePath>/config   vuelve a los valores por defecto (borra el archivo)
 * La validación del cuerpo la hace HotConfigService con el DTO de class-validator del módulo.
 */
export function createConfigController(basePath: string, service: Type<ConfigurableService>): Type<unknown> {
  @Controller(basePath)
  class HotConfigController {
    constructor(@Inject(service) private readonly config: ConfigurableService) {}

    @Get('config')
    get() {
      return this.config.snapshot();
    }

    @Post('config')
    @HttpCode(200)
    update(@Body() patch: Record<string, unknown>) {
      return this.config.update(patch ?? {});
    }

    @Delete('config')
    reset() {
      return this.config.reset();
    }
  }
  Object.defineProperty(HotConfigController, 'name', { value: `${service.name}Controller` });
  return HotConfigController;
}
