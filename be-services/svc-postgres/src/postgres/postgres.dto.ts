import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class ColumnFilterDto {
  @IsString()
  @MaxLength(63)
  column!: string;

  /** Se aplica como col::text ILIKE '%valor%'. */
  @IsString()
  @MaxLength(500)
  value!: string;
}

export class TableQueryDto {
  @IsString()
  @MaxLength(63)
  schema!: string;

  @IsString()
  @MaxLength(63)
  table!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  offset?: number;

  @IsOptional()
  @IsString()
  @MaxLength(63)
  orderBy?: string;

  @IsOptional()
  @IsIn(['asc', 'desc'])
  orderDir?: 'asc' | 'desc';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ColumnFilterDto)
  filters?: ColumnFilterDto[];
}

export class SqlQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100_000)
  sql!: string;
}
