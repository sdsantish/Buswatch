import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
  ValidateNested,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

export const MOCK_METHODS = ['ANY', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export const WEBHOOK_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE', 'GET'] as const;

@ValidatorConstraint({ name: 'headerMap' })
class HeaderMapConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return Object.entries(value as Record<string, unknown>).every(([key, item]) => /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(key) && typeof item === 'string' && /^[\t\x20-\x7e]*$/.test(item));
  }

  defaultMessage() {
    return 'headers must map valid header names to printable ASCII values';
  }
}

export class IntegrationDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  /** /mock/{namespace}/... */
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_-]{0,62}$/, { message: 'namespace must be lowercase letters, digits, "-" or "_"' })
  namespace!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;
}

export class ScenarioDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  id!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsInt()
  @Min(100)
  @Max(599)
  status!: number;

  @IsInt()
  @Min(0)
  @Max(300_000)
  latencyMs!: number;

  /** respond: contesta tras la latencia · close: corta la conexión (fallo de red simulado). */
  @IsIn(['respond', 'close'])
  mode!: 'respond' | 'close';

  @Validate(HeaderMapConstraint)
  headers!: Record<string, string>;

  /** Admite {{request.params.x}}, {{request.query.x}}, {{request.headers.x}}, {{request.body.x}}, {{uuid}}, {{now}}, {{now+5m}}. */
  @IsString()
  @MaxLength(1024 * 1024)
  body!: string;
}

export class EndpointDto {
  @IsString()
  integrationId!: string;

  @IsIn(MOCK_METHODS)
  method!: (typeof MOCK_METHODS)[number];

  /** Ruta dentro del namespace: /v1/payments/:id, /callbacks/*. */
  @IsString()
  @Matches(/^\/[A-Za-z0-9._~:@!$&'()*+,;=\/-]*$/, { message: 'path must start with "/" and contain URL path characters' })
  @MaxLength(512)
  path!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ScenarioDto)
  scenarios!: ScenarioDto[];

  @IsString()
  activeScenarioId!: string;
}

export class ActivateScenarioDto {
  @IsString()
  scenarioId!: string;
}

export class WebhookDto {
  @IsString()
  integrationId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsIn(WEBHOOK_METHODS)
  method!: (typeof WEBHOOK_METHODS)[number];

  @IsString()
  @Matches(/^https?:\/\/\S+$/, { message: 'url must be an http(s) URL' })
  @MaxLength(2048)
  url!: string;

  @Validate(HeaderMapConstraint)
  headers!: Record<string, string>;

  @IsString()
  @MaxLength(1024 * 1024)
  body!: string;
}

export class DispatchDto {
  @IsOptional()
  @IsString()
  webhookId?: string;

  @IsIn(WEBHOOK_METHODS)
  method!: (typeof WEBHOOK_METHODS)[number];

  @IsString()
  @Matches(/^https?:\/\/\S+$/, { message: 'url must be an http(s) URL' })
  @MaxLength(2048)
  url!: string;

  @Validate(HeaderMapConstraint)
  headers!: Record<string, string>;

  @IsString()
  @MaxLength(1024 * 1024)
  body!: string;
}

class ImportIntegration extends IntegrationDto {
  @IsString()
  id!: string;

  @IsString()
  createdAt!: string;
}

class ImportEndpoint extends EndpointDto {
  @IsString()
  id!: string;

  @IsString()
  createdAt!: string;
}

class ImportWebhook extends WebhookDto {
  @IsString()
  id!: string;

  @IsString()
  createdAt!: string;
}

export class ImportSandboxDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportIntegration)
  integrations!: ImportIntegration[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportEndpoint)
  endpoints!: ImportEndpoint[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportWebhook)
  webhooks!: ImportWebhook[];
}
