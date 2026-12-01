import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export const LABEL_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;
/** Claves estilo Key Vault (Database--ConnectionString) y App Configuration (Database:ConnectionString). */
export const KEY_PATTERN = /^[A-Za-z0-9._:/-]{1,256}$/;
export const FLAG_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export class UpsertItemDto {
  @IsIn(['secret', 'flag'])
  kind!: 'secret' | 'flag';

  /** Los flags se restringen además a FLAG_PATTERN en VaultStoreService. */
  @IsString()
  @Matches(KEY_PATTERN, { message: 'key may contain letters, digits and . _ : / -' })
  key!: string;

  @IsString()
  @Matches(LABEL_PATTERN, { message: 'label may contain letters, digits and . _ -' })
  label!: string;

  /** Valor del secreto (los flags no tienen valor). */
  @IsOptional()
  @IsString()
  @MaxLength(25 * 1024)
  value?: string;

  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  contentType?: string;
}

export class CreateLabelDto {
  @IsString()
  @Matches(LABEL_PATTERN, { message: 'label may contain letters, digits and . _ -' })
  name!: string;
}

class ImportItemDto extends UpsertItemDto {
  @IsString()
  @MinLength(1)
  id!: string;

  @IsString()
  createdAt!: string;

  @IsString()
  updatedAt!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class ImportVaultDto {
  @IsArray()
  @Matches(LABEL_PATTERN, { each: true })
  labels!: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportItemDto)
  items!: ImportItemDto[];
}
