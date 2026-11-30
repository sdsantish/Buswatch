import { IsString, IsOptional, IsObject, IsNumber, IsEnum } from 'class-validator'

export class CreateMockEndpointDto {
  @IsString()
  namespace: string

  @IsEnum(['GET', 'POST', 'PUT', 'DELETE', 'PATCH'])
  method: string

  @IsString()
  path: string
}

export class CreateMockScenarioDto {
  @IsString()
  name: string

  @IsNumber()
  statusCode: number

  @IsNumber()
  latencyMs: number

  @IsObject()
  @IsOptional()
  responseHeaders?: Record<string, string>

  @IsObject()
  @IsOptional()
  responseBody?: Record<string, any>
}

export class SetActiveScenarioDto {
  @IsString()
  scenarioId: string
}

export class CreateWebhookTemplateDto {
  @IsString()
  namespace: string

  @IsString()
  name: string

  @IsString()
  targetUrl: string

  @IsEnum(['POST', 'PUT', 'PATCH'])
  method: string

  @IsObject()
  @IsOptional()
  headers?: Record<string, string>

  @IsObject()
  @IsOptional()
  payload?: Record<string, any>

  @IsString()
  @IsOptional()
  hmacSecret?: string
}

export class DispatchWebhookDto {
  @IsString()
  templateId: string

  @IsObject()
  @IsOptional()
  payloadOverrides?: Record<string, any>
}
