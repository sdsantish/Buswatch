import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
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

const NAME = { message: 'name: 1-128 characters' };

export class ConnectionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsIn(['postgres', 'sqlserver', 'mysql'])
  engine!: 'postgres' | 'sqlserver' | 'mysql';

  @IsString()
  @Matches(/^[A-Za-z0-9.\-_]+$/, { message: 'host must be a hostname or IP' })
  host!: string;

  @IsInt()
  @Min(1)
  @Max(65_535)
  port!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  user!: string;

  @IsString()
  @MaxLength(256)
  password!: string;

  @IsString()
  @MaxLength(128)
  database!: string;

  @IsBoolean()
  ssl!: boolean;

  @IsBoolean()
  readOnly!: boolean;

  @IsOptional()
  @IsString()
  @Matches(/^([a-zA-Z0-9][a-zA-Z0-9_.-]*)?$/, { message: 'containerName must be a Docker container name' })
  containerName?: string;
}

class ImportConnectionDto extends ConnectionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  id!: string;
}

export class ImportConnectionsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportConnectionDto)
  connections!: ImportConnectionDto[];
}

export class ColumnFilterDto {
  @IsString()
  @MaxLength(128)
  column!: string;

  /** Matched anywhere in the value, case-insensitive. */
  @IsString()
  @MaxLength(500)
  value!: string;
}

/** Database + object names coming from the explorer (validated against the catalog by each driver). */
class ObjectRefDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128, NAME)
  database!: string;
}

export class TableQueryDto extends ObjectRefDto {
  @IsString()
  @MaxLength(128)
  schema!: string;

  @IsString()
  @MaxLength(128)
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
  @MaxLength(128)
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

export class SqlQueryDto extends ObjectRefDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100_000)
  sql!: string;
}

/** Row values: column → string (cast by the database) or null. */
@ValidatorConstraint({ name: 'rowValues' })
class RowValuesConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const entries = Object.entries(value as Record<string, unknown>);
    return entries.length <= 500 && entries.every(([key, item]) => key.length <= 128 && (item === null || (typeof item === 'string' && item.length <= 1_000_000)));
  }

  defaultMessage() {
    return 'values must map column names to strings or null';
  }
}

export class RowDto extends ObjectRefDto {
  @IsString()
  @MaxLength(128)
  schema!: string;

  @IsString()
  @MaxLength(128)
  table!: string;

  /** Primary key of the row (update and delete). */
  @IsOptional()
  @IsObject()
  @Validate(RowValuesConstraint)
  key?: Record<string, string | null>;

  /** Columns to write (insert and update). */
  @IsOptional()
  @IsObject()
  @Validate(RowValuesConstraint)
  values?: Record<string, string | null>;
}

export class NameDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128, NAME)
  name!: string;
}

export class SchemaDto extends ObjectRefDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128, NAME)
  name!: string;
}

export class ColumnSpecDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  name!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  type!: string;

  @IsBoolean()
  nullable!: boolean;

  @IsBoolean()
  primaryKey!: boolean;

  @IsBoolean()
  identity!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  defaultValue?: string;
}

export class TableDto extends ObjectRefDto {
  @IsString()
  @MaxLength(128)
  schema!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128, NAME)
  name!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ColumnSpecDto)
  columns!: ColumnSpecDto[];
}

export class TableRefDto extends ObjectRefDto {
  @IsString()
  @MaxLength(128)
  schema!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  table!: string;
}

export class AddColumnDto extends TableRefDto {
  @ValidateNested()
  @Type(() => ColumnSpecDto)
  column!: ColumnSpecDto;
}

export class LiquibaseRunDto extends ObjectRefDto {
  @IsIn(['status', 'update', 'rollback', 'validate', 'release-locks'])
  command!: 'status' | 'update' | 'rollback' | 'validate' | 'release-locks';
}

export class DropColumnDto extends TableRefDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  column!: string;
}
