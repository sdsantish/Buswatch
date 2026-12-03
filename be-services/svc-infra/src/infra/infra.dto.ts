import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export const SERVICE_PRESETS = ['service-bus', 'storage'] as const;
export type ServicePreset = (typeof SERVICE_PRESETS)[number];

export class ContainerSpecDto {
  @IsString()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_.-]+$/, { message: 'containerName must be a valid Docker container name' })
  containerName!: string;

  @IsString()
  @IsNotEmpty()
  image!: string;

  /** Puerto del contenedor -> puerto del host. */
  @IsObject()
  ports!: Record<string, string>;

  @IsOptional() @IsArray() @IsString({ each: true }) @ArrayMaxSize(100) env?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) @ArrayMaxSize(100) cmd?: string[];
  @IsOptional() @IsArray() @IsString({ each: true }) @ArrayMaxSize(20) binds?: string[];

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(600_000)
  waitTimeoutMs?: number;
}

/** POST /api/infra/ensure-service: un preset de Buswatch o un contenedor arbitrario. */
export class EnsureServiceDto {
  @ValidateIf((dto: EnsureServiceDto) => !dto.container)
  @IsIn(SERVICE_PRESETS)
  service?: ServicePreset;

  @ValidateIf((dto: EnsureServiceDto) => !dto.service)
  @ValidateNested()
  @Type(() => ContainerSpecDto)
  container?: ContainerSpecDto;
}

export class ComposeUpDto {
  @IsString()
  @IsNotEmpty()
  composeFilePath!: string;

  @IsOptional()
  @IsString()
  serviceName?: string;
}
