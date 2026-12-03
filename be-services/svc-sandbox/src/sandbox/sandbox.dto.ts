import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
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
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export const AUTH_TYPES = ['none', 'bearer', 'basic', 'apikey'] as const;
export const BODY_MODES = ['none', 'json', 'text', 'xml', 'urlencoded'] as const;

/** Outbound webhook as stored before requests replaced it. */
export interface LegacyWebhook {
  id: string;
  integrationId: string;
  name: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  createdAt: string;
}

@ValidatorConstraint({ name: 'legacyWebhooks' })
class LegacyWebhooksConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    return (
      Array.isArray(value) &&
      value.every((item) => {
        const webhook = item as Partial<LegacyWebhook>;
        return typeof webhook?.id === 'string' && typeof webhook.integrationId === 'string' && typeof webhook.name === 'string' && typeof webhook.url === 'string' && typeof webhook.body === 'string' && typeof webhook.method === 'string' && !!webhook.headers && typeof webhook.headers === 'object';
      })
    );
  }

  defaultMessage() {
    return 'webhooks must be webhook templates (id, integrationId, name, method, url, headers, body)';
  }
}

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

/** A saved request a scenario fires after answering; its templates see the mocked request as {{request.*}}. */
export class CallbackDto {
  @IsString()
  requestId!: string;

  @IsInt()
  @Min(0)
  @Max(300_000)
  delayMs!: number;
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

  /** Requests sent after this scenario answers (e.g. a provider notifying the caller's webhooks). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CallbackDto)
  callbacks?: CallbackDto[];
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

/** A key/value row (params, headers, form fields, environment variables). Disabled rows are kept but not sent. */
export class KeyValueDto {
  @IsString()
  @MaxLength(256)
  key!: string;

  @IsString()
  @MaxLength(64 * 1024)
  value!: string;

  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;
}

export class AuthDto {
  @IsIn(AUTH_TYPES)
  type!: (typeof AUTH_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(16 * 1024)
  token?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1024)
  password?: string;

  /** API key: header or query parameter name. */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  key?: string;

  @IsOptional()
  @IsString()
  @MaxLength(16 * 1024)
  value?: string;

  @IsOptional()
  @IsIn(['header', 'query'])
  addTo?: 'header' | 'query';
}

export class BodyDto {
  @IsIn(BODY_MODES)
  mode!: (typeof BODY_MODES)[number];

  @IsString()
  @MaxLength(5 * 1024 * 1024)
  raw!: string;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => KeyValueDto)
  form!: KeyValueDto[];
}

export class RequestSettingsDto {
  /** Per-request timeout; empty = the Sandbox setting. */
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(300_000)
  timeoutMs?: number;

  @IsBoolean()
  followRedirects!: boolean;

  /** HTTPS: validate the certificate (system CAs + the Buswatch local CA). */
  @IsBoolean()
  verifyTls!: boolean;
}

/** A saved HTTP request (Postman-like): sent by hand, or by a mock scenario as a callback. */
export class HttpRequestDto {
  @IsString()
  integrationId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsIn(HTTP_METHODS)
  method!: (typeof HTTP_METHODS)[number];

  /** May contain {{variables}}; it must render to an http(s) URL when sent. */
  @IsString()
  @MinLength(1)
  @MaxLength(4096)
  url!: string;

  /** Query parameters as edited (the enabled ones are also in url); kept for the disabled rows. */
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => KeyValueDto)
  params!: KeyValueDto[];

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => KeyValueDto)
  headers!: KeyValueDto[];

  @ValidateNested()
  @Type(() => AuthDto)
  auth!: AuthDto;

  @ValidateNested()
  @Type(() => BodyDto)
  body!: BodyDto;

  @ValidateNested()
  @Type(() => RequestSettingsDto)
  settings!: RequestSettingsDto;

  /** Folder of the integration that holds it; none = at the root. */
  @IsOptional()
  @IsString()
  folderId?: string | null;

  /** Free notes (what it is for, where it lands…). */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

/** Folder that groups the saved requests of an integration; folders nest through parentId. */
export class FolderDto {
  @IsString()
  integrationId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsString()
  parentId?: string | null;
}

export class EnvironmentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => KeyValueDto)
  variables!: KeyValueDto[];
}

export class ActiveEnvironmentDto {
  /** null = no environment. */
  @IsOptional()
  @IsString()
  id?: string | null;
}

/** Sends a request: a draft as edited (saved or not). requestId links the exchange to the saved one. */
export class SendDto {
  @ValidateNested()
  @Type(() => HttpRequestDto)
  request!: HttpRequestDto;

  @IsOptional()
  @IsString()
  requestId?: string;

  /** Environment whose variables apply; omitted = the active one. */
  @IsOptional()
  @IsString()
  environmentId?: string;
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

class ImportRequest extends HttpRequestDto {
  @IsString()
  id!: string;

  @IsString()
  createdAt!: string;
}

class ImportFolder extends FolderDto {
  @IsString()
  id!: string;
}

class ImportEnvironment extends EnvironmentDto {
  @IsString()
  id!: string;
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

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportRequest)
  requests?: ImportRequest[];

  /** Exports made before requests replaced webhooks: migrated on import. */
  @IsOptional()
  @IsArray()
  @Validate(LegacyWebhooksConstraint)
  webhooks?: LegacyWebhook[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportEnvironment)
  environments?: ImportEnvironment[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportFolder)
  folders?: ImportFolder[];

  @IsOptional()
  @IsString()
  activeEnvironmentId?: string | null;
}
