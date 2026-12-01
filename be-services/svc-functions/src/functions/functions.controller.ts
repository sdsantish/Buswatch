import { Body, Controller, HttpCode, Post, ServiceUnavailableException } from '@nestjs/common';
import { DockerOrchestratorService } from '@buswatch/shared-backend';
import { FunctionsAdminService } from './functions-admin.service.js';
import { FunctionHostDto, InvokeAdminDto, InvokeHttpDto, StartContainerDto } from './functions.dto.js';

/** Los hosts viajan en el cuerpo: la lista vive en el workspace de la UI (buswatch-workspace.json). */
@Controller('api/functions')
export class FunctionsController {
  constructor(
    private readonly admin: FunctionsAdminService,
    private readonly docker: DockerOrchestratorService,
  ) {}

  @Post('host/status')
  @HttpCode(200)
  status(@Body() host: FunctionHostDto) {
    return this.admin.hostStatus(host);
  }

  @Post('host/functions')
  @HttpCode(200)
  functions(@Body() host: FunctionHostDto) {
    return this.admin.listFunctions(host);
  }

  /** "Trigger Now" de Timer y disparo manual de cualquier trigger no HTTP. */
  @Post('invoke/admin')
  @HttpCode(200)
  invokeAdmin(@Body() body: InvokeAdminDto) {
    return this.admin.invokeAdmin(body, body.functionName, body.input);
  }

  @Post('invoke/http')
  @HttpCode(200)
  invokeHttp(@Body() body: InvokeHttpDto) {
    return this.admin.invokeHttp(body, body.method, body.path, body.headers, body.body);
  }

  /** Arranca el contenedor Docker del host (si la Function App corre en contenedor). */
  @Post('host/start-container')
  @HttpCode(200)
  async startContainer(@Body() body: StartContainerDto) {
    try {
      return await this.docker.containerAction(body.containerName, 'start');
    } catch (error) {
      throw new ServiceUnavailableException(
        `Could not start ${body.containerName}: ${error instanceof Error ? error.message : String(error)} (Docker endpoint ${this.docker.endpoint()})`,
      );
    }
  }
}
