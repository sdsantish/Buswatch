import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import forge from 'node-forge';
import { resolveDataDir } from '../hot-config/config-store.js';

/**
 * Local certificate authority for the HTTPS endpoints Buswatch serves to apps (Storage RBAC proxy).
 * Azure SDKs only send bearer tokens over HTTPS, so the apps must trust this CA:
 *   - Node: NODE_EXTRA_CA_CERTS=<dataDir>/tls/ca.pem
 *   - Java: a truststore that contains ca.pem (Buswatch builds one for the Function Apps it launches)
 * Files live in <dataDir>/tls and survive restarts, so a truststore built once keeps working.
 */
export interface LocalTls {
  dir: string;
  caPath: string;
  caPem: string;
  certPem: string;
  keyPem: string;
}

// vault.localtest.me (public DNS → 127.0.0.1): the Key Vault SDKs need a vault host below the challenge domain.
const SERVER_NAMES = ['localhost', 'buswatch-backend', 'host.docker.internal', 'localtest.me', '*.localtest.me'];

export function localTlsDir(): string {
  return join(resolveDataDir(), 'tls');
}

export function localCaPath(): string {
  return join(localTlsDir(), 'ca.pem');
}

let pending: Promise<LocalTls> | undefined;

export function ensureLocalTls(): Promise<LocalTls> {
  pending ??= load().catch((error: unknown) => {
    pending = undefined;
    throw error;
  });
  return pending;
}

async function load(): Promise<LocalTls> {
  const dir = localTlsDir();
  const files = { ca: join(dir, 'ca.pem'), caKey: join(dir, 'ca.key.pem'), cert: join(dir, 'server.pem'), key: join(dir, 'server.key.pem') };
  await mkdir(dir, { recursive: true });

  if (!existsSync(files.ca) || !existsSync(files.caKey)) {
    const ca = createCa();
    await writeFile(files.caKey, ca.keyPem, { mode: 0o600 });
    await writeFile(files.ca, ca.certPem);
  }
  const caPem = await readFile(files.ca, 'utf8');
  const caKeyPem = await readFile(files.caKey, 'utf8');

  const names = [...new Set([...SERVER_NAMES, hostname().toLowerCase()])];
  let certPem = existsSync(files.cert) ? await readFile(files.cert, 'utf8') : '';
  let keyPem = existsSync(files.key) ? await readFile(files.key, 'utf8') : '';
  if (!certPem || !keyPem || !coversNames(certPem, caPem, names)) {
    ({ certPem, keyPem } = createServerCert(caPem, caKeyPem, names));
    await writeFile(files.key, keyPem, { mode: 0o600 });
    await writeFile(files.cert, certPem);
  }
  return { dir, caPath: files.ca, caPem, certPem, keyPem };
}

function serial(): string {
  return `01${forge.util.bytesToHex(forge.random.getBytesSync(15))}`;
}

function years(count: number): [Date, Date] {
  const from = new Date(Date.now() - 60_000);
  const to = new Date(from);
  to.setFullYear(to.getFullYear() + count);
  return [from, to];
}

function createCa() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = serial();
  [cert.validity.notBefore, cert.validity.notAfter] = years(10);
  const subject = [
    { name: 'commonName', value: 'Buswatch Local CA' },
    { name: 'organizationName', value: 'Buswatch (local development)' },
  ];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.setExtensions([
    { name: 'basicConstraints', cA: true, critical: true },
    { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true },
    { name: 'subjectKeyIdentifier' },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return { certPem: forge.pki.certificateToPem(cert), keyPem: forge.pki.privateKeyToPem(keys.privateKey) };
}

function createServerCert(caPem: string, caKeyPem: string, names: string[]) {
  const ca = forge.pki.certificateFromPem(caPem);
  const caKey = forge.pki.privateKeyFromPem(caKeyPem);
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = serial();
  // Under 398 days: the limit clients enforce for server certificates.
  const [from] = years(0);
  cert.validity.notBefore = from;
  cert.validity.notAfter = new Date(from.getTime() + 397 * 86_400_000);
  cert.setSubject([{ name: 'commonName', value: 'localhost' }]);
  cert.setIssuer(ca.subject.attributes);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, critical: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: [...names.map((value) => ({ type: 2, value })), { type: 7, ip: '127.0.0.1' }, { type: 7, ip: '::1' }] },
  ]);
  cert.sign(caKey, forge.md.sha256.create());
  return { certPem: forge.pki.certificateToPem(cert), keyPem: forge.pki.privateKeyToPem(keys.privateKey) };
}

/** Reuses the server certificate while it is signed by the current CA, covers every name and has 30+ days left. */
function coversNames(certPem: string, caPem: string, names: string[]): boolean {
  try {
    const cert = forge.pki.certificateFromPem(certPem);
    const ca = forge.pki.certificateFromPem(caPem);
    if (!ca.verify(cert)) return false;
    if (cert.validity.notAfter.getTime() - Date.now() < 30 * 86_400_000) return false;
    const san = cert.getExtension('subjectAltName') as { altNames?: Array<{ type: number; value?: string }> } | null;
    const dns = new Set((san?.altNames ?? []).filter((item) => item.type === 2).map((item) => item.value));
    return names.every((name) => dns.has(name));
  } catch {
    return false;
  }
}
