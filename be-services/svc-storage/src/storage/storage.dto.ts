import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
} from 'class-validator';

/** Reglas de Azure: 3-63, minúsculas, dígitos y guiones simples, empieza y termina en letra o dígito. */
export const CONTAINER_NAME = /^(?!.*--)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export const PUBLIC_ACCESS = ['private', 'blob'] as const;
export type PublicAccess = (typeof PUBLIC_ACCESS)[number];

export class CreateContainerDto {
  @IsString()
  @Matches(CONTAINER_NAME, {
    message: 'name must be 3-63 chars: lowercase letters, digits and single hyphens, starting and ending with a letter or digit',
  })
  name!: string;

  @IsOptional()
  @IsIn(PUBLIC_ACCESS)
  publicAccess?: PublicAccess;
}

export class ListLevelQueryDto {
  /** Carpeta virtual actual (termina en "/"), '' = raíz. */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  prefix?: string;

  /** continuationToken de la página anterior. */
  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  pageSize?: number;
}

export class SetMetadataDto {
  /** Claves: identificadores válidos de C# (requisito de Azure); valores: texto. */
  @IsObject()
  metadata!: Record<string, string>;
}

export class BulkDeleteDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  names!: string[];
}

export class TextBlobDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1024)
  name!: string;

  @IsString()
  @MaxLength(10 * 1024 * 1024)
  content!: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  contentType?: string;
}

export class HeadBytesQueryDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4096)
  count?: number;
}
