import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ValidatorConstraint,
  Validate,
  type ValidatorConstraintInterface,
  IsArray,
  IsBoolean,
  IsIn,
  IsUUID,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { RESOURCE_NAME, ROLE_NAMES } from './rbac.js';

const CLAIM_VALUE = /^[A-Za-z0-9._:/\-]+$/;

export class CreateIdentityDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  /** The same clientId as in Azure, so local settings keep their values (default: a new one). */
  @IsOptional()
  @IsUUID()
  clientId?: string;
}

export class CreateAssignmentDto {
  @IsUUID()
  principalClientId!: string;

  @IsIn(ROLE_NAMES, { message: `role must be one of: ${ROLE_NAMES.join(', ')}` })
  role!: string;

  /** '*' = the whole account, otherwise a container or queue name. */
  @IsString()
  @Matches(RESOURCE_NAME, { message: 'resource must be * or a container, queue or secret name (letters, digits and -)' })
  resource!: string;
}

export class CreateAppDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsInt()
  @Min(1)
  @Max(1440)
  ttlMinutes!: number;

  /** App roles: van en el claim roles de los tokens client_credentials. */
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(CLAIM_VALUE, { each: true, message: 'roles may contain letters, digits and . _ : / -' })
  roles!: string[];

  /** Scopes delegados: van en scp de los tokens que se generan desde el debugger. */
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(CLAIM_VALUE, { each: true, message: 'scopes may contain letters, digits and . _ : / -' })
  scopes!: string[];
}

/** Nombres de header token-válidos y valores ASCII imprimibles (lo que aceptan los servidores HTTP). */
@ValidatorConstraint({ name: 'headerMap' })
class HeaderMapConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return Object.entries(value as Record<string, unknown>).every(([key, item]) => /^[A-Za-z0-9-]+$/.test(key) && typeof item === 'string' && /^[ -~]*$/.test(item));
  }

  defaultMessage() {
    return 'injectHeaders must map header names (letters, digits, "-") to printable ASCII values';
  }
}

export class UpsertApiDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  /** /apim/{prefix}/... */
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_-]{0,62}$/, { message: 'prefix must be lowercase letters, digits, "-" or "_"' })
  prefix!: string;

  @IsUrl({ require_tld: false, protocols: ['http', 'https'], require_protocol: true }, { message: 'targetUrl must be an http(s) URL' })
  targetUrl!: string;

  @IsBoolean()
  requireSubscription!: boolean;

  /** Header with the subscription key (empty = Ocp-Apim-Subscription-Key). */
  @IsOptional()
  @IsString()
  @Matches(/^([A-Za-z0-9-]{1,64})?$/, { message: 'subscriptionKeyHeader may contain letters, digits and "-"' })
  subscriptionKeyHeader?: string;

  @IsBoolean()
  requireJwt!: boolean;

  /** aud exigido cuando requireJwt (vacío = cualquiera). */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  requiredAudience?: string;

  /** Cada valor debe aparecer en scp o en roles del token. */
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(CLAIM_VALUE, { each: true, message: 'scopes may contain letters, digits and . _ : / -' })
  requiredScopes!: string[];

  /** Headers que el gateway añade (o sobrescribe) hacia el backend. */
  @Validate(HeaderMapConstraint)
  injectHeaders!: Record<string, string>;

  /** Headers que el gateway quita antes de reenviar. */
  @IsArray()
  @ArrayMaxSize(50)
  @Matches(/^[A-Za-z0-9-]+$/, { each: true, message: 'header names may contain letters, digits and "-"' })
  removeHeaders!: string[];
}

export class CreateKeyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  /** Key value to use (empty = random). */
  @IsOptional()
  @IsString()
  @Matches(/^([!-~]{8,256})?$/, { message: 'key must be 8-256 printable ASCII characters without spaces' })
  key?: string;
}

export class UpdateKeyDto {
  @IsBoolean()
  active!: boolean;
}

export class GenerateTokenDto {
  @IsString()
  appId!: string;

  /** aud del token. Vacío = api://{clientId}. */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  audience?: string;

  /** Claims extra (sobrescriben a los estándar salvo iss/iat/exp/nbf). */
  @IsOptional()
  @IsObject()
  customClaims?: Record<string, unknown>;
}

export class InspectTokenDto {
  @IsString()
  @MinLength(10)
  @MaxLength(32_768)
  token!: string;
}

class ImportAppDto extends CreateAppDto {
  @IsString()
  id!: string;

  @IsString()
  clientId!: string;

  @IsString()
  clientSecret!: string;

  @IsString()
  createdAt!: string;
}

class ImportApiDto extends UpsertApiDto {
  @IsString()
  id!: string;

  @IsString()
  createdAt!: string;
}

class ImportIdentityDto extends CreateIdentityDto {
  @IsString()
  id!: string;

  @IsUUID()
  declare clientId: string;

  @IsUUID()
  principalId!: string;

  @IsString()
  createdAt!: string;
}

class ImportAssignmentDto extends CreateAssignmentDto {
  @IsString()
  id!: string;

  @IsString()
  createdAt!: string;
}

class ImportKeyDto extends CreateKeyDto {
  @IsString()
  id!: string;

  @IsString()
  @Matches(/^[!-~]{8,256}$/)
  declare key: string;

  @IsBoolean()
  active!: boolean;

  @IsString()
  createdAt!: string;

  @IsOptional()
  @IsString()
  lastUsedAt?: string;

  @IsOptional()
  @IsInt()
  useCount?: number;
}

/** Reemplazo completo del estado (import del workspace). */
export class ImportStateDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportAppDto)
  apps!: ImportAppDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportApiDto)
  apis!: ImportApiDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportKeyDto)
  keys!: ImportKeyDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportIdentityDto)
  identities?: ImportIdentityDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportAssignmentDto)
  assignments?: ImportAssignmentDto[];
}
