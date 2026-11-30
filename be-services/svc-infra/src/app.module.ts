import { Module } from '@nestjs/common'
import { SharedBackendModule } from '@buswatch/shared-backend'
import { InfraModule } from './infra.module.js'

/** Proceso independiente de svc-infra (despliegue por separado). */
@Module({ imports: [SharedBackendModule, InfraModule] })
export class InfraAppModule {}
