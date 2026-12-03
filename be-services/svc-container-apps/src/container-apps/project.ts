import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, posix, relative, resolve } from 'node:path';

/** Dockerfiles that Buswatch generates outside the repository (never written into the project). */
export const GENERATED = {
  quarkusJvm: '@buswatch/quarkus-jvm',
  javaJar: '@buswatch/java-jar',
} as const;

export interface DockerfileOption {
  /** Path relative to the project, or a GENERATED id. */
  id: string;
  label: string;
  /** Command to run in the project folder before docker build (empty = none). */
  prebuild: string;
  /** Why the option needs a pre-build, or why it may fail. */
  note?: string;
  port?: number;
}

export interface Jdk {
  home: string;
  major: number;
  version: string;
}

export interface ProjectInfo {
  path: string;
  name: string;
  kind: 'quarkus' | 'spring-boot' | 'maven' | 'node' | 'docker';
  javaRelease?: number;
  dockerfiles: DockerfileOption[];
  /** Recommended option id. */
  recommended?: string;
  envFiles: string[];
  /** Suggested variables file (local.env first, then dev.env) and its matching .secrets. */
  envFile?: string;
  secretsFile?: string;
  jdks: Jdk[];
  /** JDK suggested for the pre-build (≥ the pom's release). */
  javaHome?: string;
  port?: number;
}

const SKIP = new Set(['node_modules', 'target', '.git', 'dist', 'build', '.idea', '.vscode']);

function read(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

/** Dockerfiles up to 4 levels deep (Dockerfile, Dockerfile.*, *.Dockerfile). */
function findDockerfiles(root: string, dir = root, depth = 0, found: string[] = []): string[] {
  if (depth > 4) return found;
  let entries: string[] = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (SKIP.has(entry)) continue;
    const full = join(dir, entry);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (isDir) findDockerfiles(root, full, depth + 1, found);
    else if (/^Dockerfile(\..+)?$|\.Dockerfile$/i.test(entry)) found.push(relative(root, full).replace(/\\/g, '/'));
  }
  return found;
}

function exposedPort(dockerfile: string): number | undefined {
  const match = /^\s*EXPOSE\s+(\d+)/im.exec(dockerfile);
  return match ? Number(match[1]) : undefined;
}

/** JDKs installed in the usual Windows/Linux locations, from their release file. */
export function installedJdks(): Jdk[] {
  const roots = [
    join(homedir(), '.jdks'),
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Zulu',
    'C:\\Program Files\\Amazon Corretto',
    '/usr/lib/jvm',
  ];
  const jdks: Jdk[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    let entries: string[] = [];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const home = join(root, entry);
      const release = read(join(home, 'release'));
      const version = /JAVA_VERSION="([^"]+)"/.exec(release)?.[1];
      if (!version || !existsSync(join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'))) continue;
      const real = resolve(home).toLowerCase();
      if (seen.has(real)) continue;
      seen.add(real);
      const major = Number(version.startsWith('1.') ? version.split('.')[1] : version.split(/[.+-]/)[0]);
      jdks.push({ home, major, version });
    }
  }
  return jdks.sort((a, b) => b.major - a.major);
}

/** Pre-build with the Maven wrapper when the project has one. */
function maven(root: string, args: string): string {
  // .\ explicitly: cmd does not always search the current folder (NoDefaultCurrentDirectoryInExePath).
  if (process.platform === 'win32' && existsSync(join(root, 'mvnw.cmd'))) return `.\\mvnw.cmd ${args}`;
  if (existsSync(join(root, 'mvnw'))) return `./mvnw ${args}`;
  return `mvn ${args}`;
}

export function detectProject(input: string): ProjectInfo {
  const candidate = resolve(input.trim().replace(/^"|"$/g, ''));
  if (!existsSync(candidate)) throw new Error(`${candidate} does not exist`);
  const root = statSync(candidate).isDirectory() ? candidate : dirname(candidate);

  const pom = read(join(root, 'pom.xml'));
  const pkg = read(join(root, 'package.json'));
  const kind: ProjectInfo['kind'] = /io\.quarkus|<packaging>quarkus<\/packaging>/.test(pom)
    ? 'quarkus'
    : /spring-boot/.test(pom)
      ? 'spring-boot'
      : pom
        ? 'maven'
        : pkg
          ? 'node'
          : 'docker';
  const artifact = /<artifactId>([^<]+)<\/artifactId>/.exec(pom.replace(/<parent>[\s\S]*?<\/parent>/, ''))?.[1];
  const javaRelease = Number(/<maven\.compiler\.release>(\d+)</.exec(pom)?.[1] ?? /<release>(\d+)</.exec(pom)?.[1] ?? /<java\.version>(\d+)</.exec(pom)?.[1] ?? 0) || undefined;
  const props = read(join(root, 'src', 'main', 'resources', 'application.properties'));
  const configuredPort = Number(/^\s*quarkus\.http\.port\s*=\s*(\d+)/m.exec(props)?.[1] ?? /^\s*server\.port\s*=\s*(\d+)/m.exec(props)?.[1] ?? 0) || undefined;

  const dockerfiles: DockerfileOption[] = findDockerfiles(root).map((file) => {
    const content = read(join(root, file));
    const native = /target\/\*?-?runner|\*-runner/.test(content);
    const quarkusJvm = /quarkus-app/.test(content);
    const jar = /target\/[^\s]*\.jar/.test(content);
    const prebuild = native ? maven(root, 'package -Dnative -DskipTests') : quarkusJvm || jar ? maven(root, 'package -DskipTests') : '';
    return {
      id: file,
      label: file,
      prebuild,
      note: native ? 'Copies a native runner (target/*-runner): the pre-build needs GraalVM / Mandrel on this machine' : undefined,
      port: exposedPort(content) ?? configuredPort,
    };
  });

  if (kind === 'quarkus') {
    dockerfiles.push({
      id: GENERATED.quarkusJvm,
      label: 'Quarkus JVM (generated by Buswatch)',
      prebuild: maven(root, 'package -DskipTests'),
      note: `Runs target/quarkus-app on eclipse-temurin:${javaRelease ?? 21}-jre. No GraalVM needed; the Dockerfile lives outside the repository`,
      port: configuredPort ?? 8080,
    });
  } else if (kind === 'spring-boot' || kind === 'maven') {
    dockerfiles.push({
      id: GENERATED.javaJar,
      label: 'Executable JAR (generated by Buswatch)',
      prebuild: maven(root, 'package -DskipTests'),
      note: `Runs the newest target/*.jar on eclipse-temurin:${javaRelease ?? 21}-jre`,
      port: configuredPort ?? 8080,
    });
  }

  // Native runners need GraalVM: when there is no runner yet, the generated JVM option is the safer default.
  const hasRunner = existsSync(join(root, 'target')) && readdirSync(join(root, 'target')).some((file) => file.endsWith('-runner'));
  const plain = dockerfiles.find((item) => !item.id.startsWith('@') && !item.note);
  const recommended =
    kind === 'quarkus' && !hasRunner ? GENERATED.quarkusJvm : (dockerfiles.find((item) => item.id === 'Dockerfile') ?? plain ?? dockerfiles[0])?.id;

  const envFiles: string[] = [];
  for (const dir of ['', 'pipelines/config', 'config', 'env', 'deploy']) {
    const full = join(root, dir);
    let entries: string[] = [];
    try {
      entries = readdirSync(full);
    } catch {
      continue;
    }
    for (const entry of entries) if (/\.env$|^\.env(\..+)?$|\.secrets$/i.test(entry) && statSync(join(full, entry)).isFile()) envFiles.push(dir ? `${dir}/${entry}` : entry);
  }

  // local.env (this machine) first, then dev.env; the .secrets with the same name goes with it, as in the pipeline.
  const plainFiles = envFiles.filter((file) => !file.endsWith('.secrets'));
  const named = (name: string) => plainFiles.find((file) => file === `${name}.env` || file.endsWith(`/${name}.env`));
  const envFile = named('local') ?? named('dev') ?? plainFiles.find((file) => file === '.env');
  const secretsFile = envFile ? envFiles.find((file) => file === envFile.replace(/\.env$/, '.secrets')) : undefined;

  const jdks = installedJdks();
  const javaHome = javaRelease ? jdks.filter((jdk) => jdk.major >= javaRelease).sort((a, b) => a.major - b.major)[0]?.home : undefined;

  return {
    path: root,
    name: slug(artifact ?? basename(root)),
    kind,
    javaRelease,
    dockerfiles,
    recommended,
    envFiles,
    envFile,
    secretsFile,
    jdks: kind === 'node' || kind === 'docker' ? [] : jdks,
    javaHome,
    port: dockerfiles.find((item) => item.id === recommended)?.port ?? configuredPort,
  };
}

/** Container App names: lowercase letters, digits and "-", 2-32 chars, starting with a letter. */
function slug(value: string): string {
  const clean = value.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+/g, '-');
  return clean.slice(0, 32).replace(/-+$/, '') || 'app';
}

/**
 * Files the GENERATED Dockerfiles copy, relative to the project. They are staged in a context of their own
 * so the project's .dockerignore (often written for another Dockerfile, e.g. a native runner) does not apply.
 */
export function generatedContextFiles(id: string, projectPath: string): string[] {
  if (id === GENERATED.quarkusJvm) {
    if (!existsSync(join(projectPath, 'target', 'quarkus-app', 'quarkus-run.jar'))) {
      throw new Error('target/quarkus-app/quarkus-run.jar not found: the pre-build must package the Quarkus app (e.g. mvnw.cmd package -DskipTests)');
    }
    return ['target/quarkus-app'];
  }
  const target = join(projectPath, 'target');
  const jars = existsSync(target) ? readdirSync(target).filter((name) => name.endsWith('.jar')) : [];
  if (!jars.length) throw new Error('No .jar in target/: the pre-build must package the application (e.g. mvnw.cmd package -DskipTests)');
  return jars.map((name) => `target/${name}`);
}

/** Folder of the build context (and of the image) with the project's local files, see localFilesDir. */
export const LOCAL_FILES_CONTEXT = 'buswatch-files';
export const LOCAL_FILES_IMAGE_PATH = '/buswatch/files';

/**
 * Local-only files for the replicas (certificates, PEMs, fixtures): a `local-files/` folder next to the project's
 * env file (e.g. pipelines/config/local-files/). The generated Dockerfiles copy it to /buswatch/files/, so a
 * variable can point at /buswatch/files/<name>. Relative to the project; undefined when there is none.
 */
export function localFilesDir(projectPath: string, envFile?: string): string | undefined {
  const dir = posix.join(envFile ? posix.dirname(envFile.replace(/\\/g, '/')) : '.', 'local-files');
  const full = join(projectPath, dir);
  return existsSync(full) && statSync(full).isDirectory() ? dir : undefined;
}

/** Dockerfile content for the GENERATED options (built with the staged context of generatedContextFiles). */
export function generatedDockerfile(id: string, javaRelease = 21, localFiles = false): string {
  const base = `eclipse-temurin:${javaRelease}-jre`;
  const files = localFiles ? [`COPY ${LOCAL_FILES_CONTEXT}/ ${LOCAL_FILES_IMAGE_PATH}/`] : [];
  if (id === GENERATED.quarkusJvm) {
    return [
      `FROM ${base}`,
      'WORKDIR /deployments',
      'COPY target/quarkus-app/lib/ /deployments/lib/',
      'COPY target/quarkus-app/*.jar /deployments/',
      'COPY target/quarkus-app/app/ /deployments/app/',
      'COPY target/quarkus-app/quarkus/ /deployments/quarkus/',
      ...files,
      'ENV QUARKUS_HTTP_HOST=0.0.0.0',
      'EXPOSE 8080',
      'ENTRYPOINT ["java", "-jar", "/deployments/quarkus-run.jar"]',
      '',
    ].join('\n');
  }
  return [`FROM ${base}`, 'WORKDIR /app', 'COPY target/*.jar /app/', ...files, 'EXPOSE 8080', 'ENTRYPOINT ["sh", "-c", "exec java -jar $(ls -t /app/*.jar | grep -v -- -plain.jar | head -1)"]', ''].join('\n');
}

/**
 * Key Vault reference in a value, as Azure Container Apps / App Service accept them:
 *   https://<vault>.vault.azure.net/secrets/<name>[/<version>]   (secretref keyVaultUrl)
 *   @Microsoft.KeyVault(SecretUri=…) or @Microsoft.KeyVault(VaultName=…;SecretName=…[;SecretVersion=…])
 * Locally the vault name is ignored: the secret comes from Buswatch Key Vault by its name.
 */
export function keyVaultReference(value: string): { secret: string; version?: string } | undefined {
  const text = value.trim();
  const uri = /^https:\/\/[^/]+\.vault\.azure\.net\/secrets\/([^/?#\s]+)(?:\/([^/?#\s]+))?\/?$/i.exec(text);
  if (uri) return { secret: decodeURIComponent(uri[1]), version: uri[2] || undefined };
  const reference = /^@Microsoft\.KeyVault\((.*)\)$/i.exec(text);
  if (!reference) return undefined;
  const inner = /SecretUri=([^;]+)/i.exec(reference[1])?.[1];
  if (inner) return keyVaultReference(inner.trim());
  const name = /SecretName=([^;]+)/i.exec(reference[1])?.[1]?.trim();
  return name ? { secret: name, version: /SecretVersion=([^;]+)/i.exec(reference[1])?.[1]?.trim() || undefined } : undefined;
}

/** KEY=VALUE lines (comments, "export " and quotes allowed). */
export function parseEnvFile(text: string): Array<[string, string]> {
  const result: Array<[string, string]> = [];
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, '');
    result.push([line.slice(0, eq).trim(), value]);
  }
  return result;
}
