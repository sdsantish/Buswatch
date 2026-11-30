import { BadRequestException, Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';
import { ProcessIncomingMessageUseCase } from './application/use-cases/process-incoming-message.use-case.js';
import { StreamActiveMessagesUseCase } from './application/use-cases/stream-active-messages.use-case.js';
import { DeleteMessageDto, EntityTargetDto, PeekMessagesDto, PurgeDto, ReceiveMessagesDto, SendMessageDto } from './application/dto/message.dto.js';
import { ServiceBusStatusService } from './infrastructure/status/service-bus-status.service.js';
import type { EntityTarget } from './domain/entities/event-message.entity.js';
import { ServiceBusConsumer } from './infrastructure/adapters/azure/service-bus.consumer.js';
import { ServiceBusConfigService } from './infrastructure/config/service-bus.config.js';

@Controller('api/service-bus')
export class ServiceBusMonitorController {
  constructor(
    private readonly serviceBus: ServiceBusConsumer,
    private readonly processMessage: ProcessIncomingMessageUseCase,
    private readonly streamMessages: StreamActiveMessagesUseCase,
    private readonly hot: ServiceBusConfigService,
    private readonly status: ServiceBusStatusService,
    private readonly docker: DockerOrchestratorService,
  ) {}

  @Get('entities')
  listEntities() {
    return this.serviceBus.listEntities();
  }

  @Get('stats')
  stats() {
    return this.serviceBus.stats();
  }

  /** Comprueba ahora (y publica sb:status si cambió). */
  @Get('health')
  health() {
    return this.status.refresh();
  }

  /** Pool AMQP vigente: links cacheados. */
  @Get('pool')
  pool() {
    return this.hot.pool.stats;
  }

  /**
   * "Spin Up Emulator": levanta emulador + SQL en segundo plano (contenedores existentes vía API de
   * Docker, o docker compose con el archivo de Settings), espera a /health y reconecta el pool.
   * El progreso llega por la sala "sb" (infra:service, infra:compose, infra:ensure).
   */
  @Post('ensure-up')
  @HttpCode(200)
  async ensureUp() {
    const config = this.hot.config;
    const result = await this.docker.ensureStack({
      name: 'service-bus',
      progressRoom: 'sb',
      ready: { url: config.healthUrl, accept: (status) => status === 200 },
      compose: config.composeFile ? { file: config.composeFile, service: config.composeService || undefined } : undefined,
      containers: [
        { containerName: 'servicebus-mssql', image: 'mcr.microsoft.com/mssql/server:2022-latest', ports: {}, waitForPorts: [], creatable: false },
        {
          containerName: 'servicebus-emulator',
          image: 'mcr.microsoft.com/azure-messaging/servicebus-emulator:latest',
          ports: { '5672': '5672', '5300': '5300' },
          creatable: false,
        },
      ],
    });
    if (result.status !== 'already-running') await this.hot.reconnect();
    await this.status.refresh();
    return result;
  }

  @Post('messages/peek')
  @HttpCode(200)
  peekMessages(@Body() request: PeekMessagesDto) {
    return this.streamMessages.execute(this.target(request), request.subQueue ?? 'active', request.maxMessages ?? 100);
  }

  @Post('messages/send')
  async sendMessage(@Body() request: SendMessageDto) {
    const messageId = await this.processMessage.execute(this.target(request), {
      body: request.body,
      contentType: request.contentType,
      messageId: request.messageId,
      correlationId: request.correlationId,
      sessionId: request.sessionId,
      subject: request.subject,
      applicationProperties: this.properties(request.applicationProperties),
    });
    return { messageId };
  }

  /** Modo "Receive & Delete": consume y devuelve los mensajes más antiguos. */
  @Post('messages/receive')
  @HttpCode(200)
  async receive(@Body() request: ReceiveMessagesDto) {
    const messages = await this.serviceBus.receiveAndDelete(
      this.target(request),
      request.subQueue ?? 'active',
      request.maxMessages ?? 10,
      request.maxWaitMs ?? 1500,
    );
    return { received: messages.length, messages };
  }

  @Post('messages/purge')
  @HttpCode(200)
  async purge(@Body() request: PurgeDto) {
    const removed = await this.serviceBus.purge(this.target(request), request.subQueue ?? 'active');
    return { removed };
  }

  @Post('messages/delete')
  @HttpCode(200)
  deleteMessage(@Body() request: DeleteMessageDto) {
    return this.serviceBus.deleteMessage(this.target(request), request.subQueue ?? 'active', request.sequenceNumber, request.sessionId);
  }

  private target(request: EntityTargetDto): EntityTarget {
    return { entityType: request.entityType, entityName: request.entityName, subscriptionName: request.subscriptionName };
  }

  private properties(value: Record<string, unknown> | undefined): Record<string, string | number | boolean> | undefined {
    if (!value) return undefined;
    for (const [key, item] of Object.entries(value)) {
      if (!['string', 'number', 'boolean'].includes(typeof item)) {
        throw new BadRequestException(`applicationProperties.${key} must be a string, number or boolean`);
      }
    }
    return value as Record<string, string | number | boolean>;
  }
}
