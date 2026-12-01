import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ensureLocalTls } from '@buswatch/shared-backend';

const STORE_PASSWORD = 'changeit';

export interface IdentityEnvironment {
  env: Record<string, string>;
  /** Lines for the app log: what was injected, or why something could not be. */
  notes: string[];
}

/**
 * Environment that lets an app use Azure identities locally without code changes:
 *   - IDENTITY_ENDPOINT / IDENTITY_HEADER: ManagedIdentityCredential gets tokens from the local /msi/token.
 *   - NODE_EXTRA_CA_CERTS (Node) or JAVA_TOOL_OPTIONS with a truststore (Java): trust the local CA of the
 *     Storage RBAC proxy, which must be HTTPS because the SDKs only send tokens over TLS.
 */
export async function identityEnvironment(identityUrl: string, runtime: string, base: NodeJS.ProcessEnv): Promise<IdentityEnvironment> {
  const env: Record<string, string> = {};
  const notes: string[] = [];
  const root = identityUrl.replace(/\/+$/, '');
  try {
    const response = await fetch(`${root}/api/gateway/state`, { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const state = (await response.json()) as { identityHeader?: string };
    if (!state.identityHeader) throw new Error('the gateway did not return identityHeader');
    env.IDENTITY_ENDPOINT = `${root}/msi/token`;
    env.IDENTITY_HEADER = state.identityHeader;
    notes.push(`IDENTITY_ENDPOINT=${env.IDENTITY_ENDPOINT} (managed identities from Identity & Gateway)`);
  } catch (error) {
    notes.push(`Managed identity endpoint not injected: Identity & Gateway is not reachable at ${root} (${(error as Error).message})`);
  }

  try {
    const tls = await ensureLocalTls();
    if (runtime === 'node') {
      env.NODE_EXTRA_CA_CERTS = tls.caPath;
      notes.push(`NODE_EXTRA_CA_CERTS=${tls.caPath}`);
    } else if (runtime === 'java-maven') {
      const store = await javaTruststore(tls.dir, tls.caPath, base);
      const options = `-Djavax.net.ssl.trustStore=${quoteJvm(store)} -Djavax.net.ssl.trustStorePassword=${STORE_PASSWORD} -Djavax.net.ssl.trustStoreType=PKCS12`;
      env.JAVA_TOOL_OPTIONS = [base.JAVA_TOOL_OPTIONS, options].filter(Boolean).join(' ');
      notes.push(`JAVA_TOOL_OPTIONS trusts the Buswatch local CA (${store})`);
    }
  } catch (error) {
    notes.push(`The local CA is not trusted by this app: ${(error as Error).message}`);
  }
  return { env, notes };
}

/** The JDK's cacerts plus the local CA, rebuilt when the CA changes; public CAs keep working. */
async function javaTruststore(dir: string, caPath: string, base: NodeJS.ProcessEnv): Promise<string> {
  const store = join(dir, 'java-truststore.p12');
  if (existsSync(store) && statSync(store).mtimeMs >= statSync(caPath).mtimeMs) return store;
  const javaHome = base.JAVA_HOME ?? findJavaHome();
  if (!javaHome) throw new Error('JAVA_HOME is not set and java is not on PATH');
  const keytool = join(javaHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
  if (!existsSync(keytool)) throw new Error(`${keytool} not found`);
  const cacerts = join(javaHome, 'lib', 'security', 'cacerts');
  await rm(store, { force: true });
  const run = (args: string[]) => {
    const result = spawnSync(keytool, args, { encoding: 'utf8', timeout: 60_000 });
    if (result.status !== 0) throw new Error(`keytool ${args[0]} failed: ${(result.stderr || result.stdout || String(result.error)).trim().slice(0, 300)}`);
  };
  if (existsSync(cacerts)) {
    run(['-importkeystore', '-noprompt', '-srckeystore', cacerts, '-srcstorepass', STORE_PASSWORD, '-destkeystore', store, '-deststoretype', 'PKCS12', '-deststorepass', STORE_PASSWORD]);
  }
  run(['-importcert', '-noprompt', '-trustcacerts', '-alias', 'buswatch-local-ca', '-file', caPath, '-keystore', store, '-storetype', 'PKCS12', '-storepass', STORE_PASSWORD]);
  return store;
}

/** java -XshowSettings:properties prints java.home on stderr. */
function findJavaHome(): string | undefined {
  const result = spawnSync('java', ['-XshowSettings:properties', '-version'], { encoding: 'utf8', timeout: 20_000, shell: process.platform === 'win32' });
  return /java\.home = (.+)/.exec(result.stderr ?? '')?.[1]?.trim();
}

/** JAVA_TOOL_OPTIONS splits on spaces; quoted values keep paths such as "0 - Utils" in one piece. */
function quoteJvm(path: string): string {
  return /\s/.test(path) ? `"${path}"` : path;
}
