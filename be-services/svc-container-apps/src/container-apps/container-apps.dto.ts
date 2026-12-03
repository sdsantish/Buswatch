import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

/** Azure Container Apps naming: lowercase letters, digits and "-", starts with a letter, 2-32 chars. */
export const APP_NAME = /^[a-z][a-z0-9-]{0,30}[a-z0-9]$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/;

export class CreateEnvironmentDto {
  @Matches(APP_NAME, { message: 'name: lowercase letters, digits and "-", 2-32 characters, starting with a letter' })
  name!: string;
}

export class EnvVarDto {
  @Matches(ENV_NAME, { message: 'Environment variable names may contain letters, digits, "_", "." and "-"' })
  name!: string;

  /** Literal value; ignored when secretRef is set. */
  @IsOptional()
  @IsString()
  @MaxLength(32_768)
  value?: string;

  /** Name of a Key Vault secret (svc-vault) resolved when the revision starts. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(127)
  secretRef?: string;
}

export class IngressDto {
  @IsBoolean()
  enabled!: boolean;

  /** true: reachable from the host (localhost:hostPort); false: only inside the environment network. */
  @IsBoolean()
  external!: boolean;

  @IsInt()
  @Min(1)
  @Max(65_535)
  targetPort!: number;

  /** Host port of the external ingress; omitted = assigned from ingressPortStart. */
  @IsOptional()
  @IsInt()
  @Min(1024)
  @Max(65_535)
  hostPort?: number;
}

export class ResourcesDto {
  @IsOptional()
  @IsInt()
  @Min(6)
  @Max(65_536)
  memoryMb?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.05)
  @Max(64)
  cpus?: number;
}

/** A project folder on this machine: optional pre-build on the host, then docker build. */
export class ProjectSourceDto {
  @IsString()
  @MinLength(3)
  @MaxLength(1024)
  path!: string;

  /** Dockerfile relative to the project, or @buswatch/quarkus-jvm / @buswatch/java-jar (generated). */
  @IsString()
  @MinLength(1)
  @MaxLength(1024)
  dockerfile!: string;

  /** Command run in the project folder before docker build (e.g. mvnw.cmd package -DskipTests). */
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  prebuild?: string;

  /** JDK for the pre-build (JAVA_HOME and PATH). */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  javaHome?: string;

  /** Env file relative to the project (e.g. pipelines/config/dev.env), re-read on every deploy. */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  envFile?: string;

  /** Secrets file relative to the project (e.g. pipelines/config/local.secrets): KEY=value or KEY=<Key Vault secret URI>. */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  secretsFile?: string;

  /** Java release for the generated Dockerfiles' runtime image. */
  @IsOptional()
  @IsInt()
  @Min(8)
  @Max(99)
  javaRelease?: number;
}

/** Everything that defines a revision: changing any of it creates a new one. */
export class RevisionTemplateDto {
  @IsIn(['image', 'dockerfile', 'project'])
  source!: 'image' | 'dockerfile' | 'project';

  @IsOptional()
  @ValidateNested()
  @Type(() => ProjectSourceDto)
  project?: ProjectSourceDto;

  /** Image reference (source=image), e.g. mcr.microsoft.com/k8se/quickstart:latest or my-service:local. */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._\-/:@]*$/, { message: 'image must be a docker image reference' })
  image?: string;

  /** Absolute path of a Dockerfile on this machine (source=dockerfile). */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  dockerfile?: string;

  /** Build context; defaults to the Dockerfile's folder. */
  @IsOptional()
  @IsString()
  @MaxLength(1024)
  context?: string;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => EnvVarDto)
  env!: EnvVarDto[];

  @ValidateNested()
  @Type(() => IngressDto)
  ingress!: IngressDto;

  @ValidateNested()
  @Type(() => ResourcesDto)
  resources!: ResourcesDto;
}

export class CreateAppDto {
  @Matches(APP_NAME, { message: 'name: lowercase letters, digits and "-", 2-32 characters, starting with a letter' })
  name!: string;

  @Matches(APP_NAME, { message: 'environment must be an existing environment name' })
  environment!: string;

  @IsInt()
  @Min(0)
  @Max(20)
  replicas!: number;

  @ValidateNested()
  @Type(() => RevisionTemplateDto)
  template!: RevisionTemplateDto;
}

export class DetectProjectDto {
  @IsString()
  @MinLength(3)
  @MaxLength(1024)
  path!: string;
}

export class ScaleDto {
  @IsInt()
  @Min(0)
  @Max(20)
  replicas!: number;
}

class ImportRevisionDto {
  @IsString()
  name!: string;

  @IsInt()
  index!: number;

  @ValidateNested()
  @Type(() => RevisionTemplateDto)
  template!: RevisionTemplateDto;

  @IsString()
  createdAt!: string;
}

class ImportAppDto {
  @Matches(APP_NAME)
  name!: string;

  @Matches(APP_NAME)
  environment!: string;

  @IsInt()
  @Min(0)
  @Max(20)
  replicas!: number;

  @IsOptional()
  @IsString()
  activeRevision?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportRevisionDto)
  revisions!: ImportRevisionDto[];

  @IsString()
  createdAt!: string;
}

class ImportEnvironmentDto extends CreateEnvironmentDto {
  @IsString()
  createdAt!: string;
}

/** Workspace import: replaces the definitions and brings every app to its active revision and replicas. */
export class ImportStateDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportEnvironmentDto)
  environments!: ImportEnvironmentDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImportAppDto)
  apps!: ImportAppDto[];
}
