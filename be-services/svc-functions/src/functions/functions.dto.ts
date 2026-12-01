import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'appSettings' })
class AppSettingsConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.length <= 500 && entries.every(([key, item]) => /^[A-Za-z_][A-Za-z0-9_.:-]{0,255}$/.test(key) && typeof item === 'string' && item.length <= 32_768);
  }

  defaultMessage() {
    return 'env must map names (letters, digits, "_", ".", ":", "-") to string values';
  }
}

/** Host de Functions al que se habla (la UI guarda la lista en el workspace). */
export class FunctionHostDto {
  @IsString()
  @Matches(/^[A-Za-z0-9.-]+$/, { message: 'host must be a hostname or IP' })
  host!: string;

  @IsInt()
  @Min(1)
  @Max(65_535)
  port!: number;

  /** Master key (_master) si el host la exige. */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  masterKey?: string;
}

export class InvokeAdminDto extends FunctionHostDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_.-]+$/, { message: 'functionName contains invalid characters' })
  functionName!: string;

  /** Texto que recibe la función como "input" (p. ej. JSON de un mensaje de cola). */
  @IsOptional()
  @IsString()
  @MaxLength(1024 * 1024)
  input?: string;
}

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

export class InvokeHttpDto extends FunctionHostDto {
  @IsIn(HTTP_METHODS)
  method!: (typeof HTTP_METHODS)[number];

  /** Ruta relativa al host, p. ej. /api/orders?id=1 */
  @IsString()
  @IsNotEmpty()
  @Matches(/^\//, { message: 'path must start with "/"' })
  @MaxLength(2048)
  path!: string;

  @IsOptional()
  @IsObject()
  headers?: Record<string, string>;

  @IsOptional()
  @IsString()
  @MaxLength(5 * 1024 * 1024)
  body?: string;
}

export class StartContainerDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/, { message: 'containerName must be a valid Docker container name' })
  containerName!: string;
}

/** Function App local por ruta (Buswatch la compila, la levanta y sigue su estado). */
export class CreateLocalAppDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  path!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1024)
  @Max(65_535)
  port?: number;

  @IsOptional()
  @IsObject()
  @Validate(AppSettingsConstraint)
  env?: Record<string, string>;
}

export class UpdateLocalAppDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(1024)
  @Max(65_535)
  port?: number;

  @IsOptional()
  @IsObject()
  @Validate(AppSettingsConstraint)
  env?: Record<string, string>;
}

export class StartLocalAppDto {
  /** Forzar build (mvn package / npm install + build) aunque ya exista. */
  @IsOptional()
  @IsBoolean()
  build?: boolean;
}

export class DetectPathDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  path!: string;
}
