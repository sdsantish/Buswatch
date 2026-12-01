import { Module } from '@nestjs/common';
import { createConfigController } from '@buswatch/shared-backend';
import { ProcessIncomingMessageUseCase } from './application/use-cases/process-incoming-message.use-case.js';
import { StreamActiveMessagesUseCase } from './application/use-cases/stream-active-messages.use-case.js';
import { ServiceBusConsumer } from './infrastructure/adapters/azure/service-bus.consumer.js';
import { EVENT_REPOSITORY } from './infrastructure/config/tokens.js';
import { ServiceBusConfigService } from './infrastructure/config/service-bus.config.js';
import { ServiceBusRealtimeGateway } from './infrastructure/adapters/websocket/realtime.gateway.js';
import { ServiceBusMonitorController } from './service-bus-monitor.controller.js';
import { ServiceBusStatusService } from './infrastructure/status/service-bus-status.service.js';
import { ServiceBusTopologyService } from './infrastructure/admin/service-bus-topology.service.js';

/**
 * Dominio Service Bus: /api/service-bus/* + live tail en la sala "sb".
 * Lo montan svc-service-bus (proceso propio, :4001) y api-gateway (todos los dominios, :4000).
 * Requiere SharedBackendModule en el módulo raíz del proceso.
 */
@Module({
  controllers: [ServiceBusMonitorController, createConfigController('api/service-bus', ServiceBusConfigService)],
  providers: [
    ServiceBusConfigService,
    ServiceBusTopologyService,
    ServiceBusConsumer,
    { provide: EVENT_REPOSITORY, useExisting: ServiceBusConsumer },
    ProcessIncomingMessageUseCase,
    StreamActiveMessagesUseCase,
    ServiceBusRealtimeGateway,
    ServiceBusStatusService,
  ],
})
export class ServiceBusModule {}
