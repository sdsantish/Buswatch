import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

export interface Jdk {
  home: string;
  major: number;
  version: string;
}

/**
 * Java version a Maven project needs: the highest of maven-compiler-plugin <release>/<source>/<target>,
 * the maven.compiler.* / java.version properties and the Functions plugin <javaVersion>.
 * Property references (${java.version}) are resolved against <properties>.
 */
export function requiredJavaVersion(pomPath: string): number | undefined {
  if (!existsSync(pomPath)) return undefined;
  const pom = readFileSync(pomPath, 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const properties = new Map<string, string>();
  const block = /<properties>([\s\S]*?)<\/properties>/.exec(pom)?.[1] ?? '';
  for (const match of block.matchAll(/<([\w.-]+)>\s*([^<]*?)\s*<\/\1>/g)) properties.set(match[1]!, match[2]!);
  const resolve = (value: string) => value.replace(/\$\{([\w.-]+)\}/g, (_, name: string) => properties.get(name) ?? '');
  const versions: number[] = [];
  const add = (raw: string | undefined) => {
    if (!raw) return;
    const value = resolve(raw).trim();
    // "1.8" means 8.
    const major = Number(/^1\.(\d+)$/.exec(value)?.[1] ?? /^(\d+)/.exec(value)?.[1]);
    if (Number.isFinite(major) && major > 0) versions.push(major);
  };
  for (const tag of ['release', 'source', 'target', 'javaVersion']) for (const match of pom.matchAll(new RegExp(`<${tag}>([^<]+)</${tag}>`, 'g'))) add(match[1]);
  for (const name of ['maven.compiler.release', 'maven.compiler.source', 'maven.compiler.target', 'java.version']) add(properties.get(name));
  return versions.length ? Math.max(...versions) : undefined;
}

/** JDK at a JAVA_HOME, from its `release` file (JAVA_VERSION="25.0.2"). */
export function jdkAt(home: string): Jdk | undefined {
  const release = join(home, 'release');
  if (!existsSync(release) || !existsSync(join(home, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'))) return undefined;
  const version = /JAVA_VERSION="([^"]+)"/.exec(readFileSync(release, 'utf8'))?.[1];
  if (!version) return undefined;
  const major = Number(/^1\.(\d+)/.exec(version)?.[1] ?? /^(\d+)/.exec(version)?.[1]);
  return Number.isFinite(major) ? { home, major, version } : undefined;
}

/** JDKs in the usual install folders (vendor installers, IntelliJ ~/.jdks, SDKMAN, macOS, Linux). */
export function installedJdks(extraRoots: string[] = []): Jdk[] {
  const roots =
    process.platform === 'win32'
      ? ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'Amazon Corretto', 'BellSoft', 'Semeru', 'OpenJDK'].flatMap((vendor) =>
          [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((base) => join(base!, vendor)),
        )
      : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', join(homedir(), '.sdkman', 'candidates', 'java')];
  roots.push(join(homedir(), '.jdks'), ...extraRoots);
  const found = new Map<string, Jdk>();
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const entry of safeReaddir(root)) {
      for (const home of [join(root, entry), join(root, entry, 'Contents', 'Home')]) {
        const jdk = jdkAt(home);
        if (jdk) found.set(home.toLowerCase(), jdk);
      }
    }
  }
  return [...found.values()];
}

function safeReaddir(path: string): string[] {
  try {
    return readdirSync(path);
  } catch {
    return [];
  }
}

/**
 * The JDK for a project that needs `required`: the current JAVA_HOME when it is new enough, otherwise the
 * installed JDK with the lowest major version that satisfies it (the closest to what the project targets).
 */
export function pickJdk(required: number, current: Jdk | undefined, installed: Jdk[]): Jdk | undefined {
  if (current && current.major >= required) return current;
  return installed.filter((jdk) => jdk.major >= required).sort((a, b) => a.major - b.major || b.version.localeCompare(a.version, undefined, { numeric: true }))[0];
}

/** Sets JAVA_HOME and puts its bin first on PATH (the Windows key is "Path"). */
export function withJavaHome(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === 'path') ?? 'PATH';
  return { ...env, JAVA_HOME: home, [pathKey]: [join(home, 'bin'), env[pathKey]].filter(Boolean).join(delimiter) };
}
