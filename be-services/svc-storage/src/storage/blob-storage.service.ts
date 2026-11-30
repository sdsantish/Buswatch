import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { BlobSASPermissions, RestError, type BlobItem, type BlobPrefix, type ContainerClient } from '@azure/storage-blob';
import type { Readable } from 'node:stream';
import { RealtimeService } from '@buswatch/shared-backend';
import { StorageConfigService } from './storage.config.js';
import type { IncomingMessage } from 'node:http';
import { CONTAINER_NAME, type PublicAccess } from './storage.dto.js';
import { streamUpload, type StreamUploadOptions, type UploadedBlob } from './stream-upload.js';

const COUNT_CAP = 5000;
const METADATA_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DELETE_CONCURRENCY = 8;

export interface ContainerSummary {
  name: string;
  lastModified?: string;
  publicAccess: PublicAccess | 'container';
  blobCount: number;
  blobCountCapped: boolean;
}

export interface BlobSummary {
  name: string;
  size: number;
  lastModified?: string;
  contentType?: string;
}

export type StorageChange = 'uploaded' | 'created' | 'deleted' | 'metadata' | 'container-created' | 'container-deleted';

export interface LevelPage {
  container: string;
  prefix: string;
  /** Carpetas virtuales del nivel (prefijos que terminan en "/"). */
  folders: string[];
  blobs: BlobSummary[];
  /** Para pedir la página siguiente (byPage). */
  continuationToken?: string;
}

@Injectable()
export class BlobStorageService {
  constructor(
    private readonly hot: StorageConfigService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Push a la sala "storage": los clientes refrescan solo lo afectado. */
  private changed(container: string, action: StorageChange, names: string[] = []): void {
    this.realtime.emit('storage', 'storage:changed', { container, action, names });
  }

  /** Cliente vigente de la configuración en caliente. */
  private get client() {
    return this.hot.client;
  }

  private get publicBlobEndpoint() {
    return this.hot.publicBlobEndpoint;
  }

  async status(): Promise<{ status: 'up' | 'down'; latencyMs: number; detail: string; endpoint: string }> {
    const started = Date.now();
    try {
      await this.client.getProperties({ abortSignal: AbortSignal.timeout(2500) });
      return { status: 'up', latencyMs: Date.now() - started, detail: 'Blob service reachable', endpoint: this.publicBlobEndpoint };
    } catch (error) {
      return {
        status: 'down',
        latencyMs: Date.now() - started,
        detail: error instanceof Error ? error.message : 'Azurite unreachable',
        endpoint: this.publicBlobEndpoint,
      };
    }
  }

  // ---------------------------------------------------------------- containers

  async listContainers(): Promise<ContainerSummary[]> {
    return this.guard(async () => {
      const containers: ContainerSummary[] = [];
      for await (const container of this.client.listContainers()) {
        let blobCount = 0;
        for await (const page of this.client.getContainerClient(container.name).listBlobsFlat().byPage({ maxPageSize: 1000 })) {
          blobCount += page.segment.blobItems.length;
          if (blobCount >= COUNT_CAP) break;
        }
        containers.push({
          name: container.name,
          lastModified: container.properties.lastModified?.toISOString(),
          publicAccess: container.properties.publicAccess ?? 'private',
          blobCount: Math.min(blobCount, COUNT_CAP),
          blobCountCapped: blobCount >= COUNT_CAP,
        });
      }
      return containers;
    });
  }

  async createContainer(name: string, publicAccess: PublicAccess = 'private'): Promise<ContainerSummary> {
    return this.guard(async () => {
      const response = await this.client
        .getContainerClient(name)
        .createIfNotExists(publicAccess === 'blob' ? { access: 'blob' } : undefined);
      if (!response.succeeded) throw new BadRequestException(`Container "${name}" already exists`);
      this.changed(name, 'container-created');
      return { name, publicAccess, blobCount: 0, blobCountCapped: false, lastModified: new Date().toISOString() };
    });
  }

  async deleteContainer(name: string): Promise<void> {
    const client = await this.existingContainer(name);
    await this.guard(() => client.delete());
    this.changed(name, 'container-deleted');
  }

  async containerInfo(name: string) {
    const client = await this.existingContainer(name);
    return this.guard(async () => {
      const properties = await client.getProperties();
      return {
        name,
        url: this.publicUrl(name),
        publicAccess: properties.blobPublicAccess ?? 'private',
        lastModified: properties.lastModified?.toISOString(),
        etag: properties.etag,
        metadata: properties.metadata ?? {},
      };
    });
  }

  // ---------------------------------------------------------------- listing

  /**
   * Un nivel de la jerarquía virtual: listBlobsByHierarchy('/') con paginación byPage para no
   * cargar contenedores grandes de una vez.
   */
  async listLevel(container: string, prefix = '', cursor?: string, pageSize = 500): Promise<LevelPage> {
    const client = await this.existingContainer(container);
    if (prefix && !prefix.endsWith('/')) throw new BadRequestException('prefix must end with "/"');
    return this.guard(async () => {
      const iterator = client.listBlobsByHierarchy('/', { prefix }).byPage({ continuationToken: cursor || undefined, maxPageSize: pageSize });
      const page = (await iterator.next()).value;
      if (!page) return { container, prefix, folders: [], blobs: [] };
      return {
        container,
        prefix,
        folders: page.segment.blobPrefixes?.map((item: BlobPrefix) => item.name) ?? [],
        blobs: page.segment.blobItems.map((blob: BlobItem) => ({
          name: blob.name,
          size: blob.properties.contentLength ?? 0,
          lastModified: blob.properties.lastModified?.toISOString(),
          contentType: blob.properties.contentType,
        })),
        continuationToken: page.continuationToken || undefined,
      };
    });
  }

  // ---------------------------------------------------------------- blobs

  async download(container: string, name: string): Promise<{ stream: Readable; contentType: string; contentLength?: number }> {
    const blob = (await this.existingContainer(container)).getBlobClient(this.blobName(name));
    return this.guard(async () => {
      const response = await blob.download();
      return {
        stream: response.readableStreamBody as Readable,
        contentType: response.contentType ?? 'application/octet-stream',
        contentLength: response.contentLength,
      };
    });
  }

  /** Primeros bytes (descarga por rango) para la vista previa de binarios. */
  async headBytes(container: string, name: string, count = 256): Promise<{ base64: string; total: number; read: number }> {
    const blob = (await this.existingContainer(container)).getBlobClient(this.blobName(name));
    return this.guard(async () => {
      const properties = await blob.getProperties();
      const total = properties.contentLength ?? 0;
      if (total === 0) return { base64: '', total, read: 0 };
      const buffer = await blob.downloadToBuffer(0, Math.min(count, total));
      return { base64: buffer.toString('base64'), total, read: buffer.length };
    });
  }

  async properties(container: string, name: string) {
    const blob = (await this.existingContainer(container)).getBlobClient(this.blobName(name));
    return this.guard(async () => {
      const properties = await blob.getProperties();
      return {
        name,
        container,
        url: this.publicUrl(`${container}/${name.split('/').map(encodeURIComponent).join('/')}`),
        etag: properties.etag,
        contentType: properties.contentType,
        contentLength: properties.contentLength ?? 0,
        contentMD5: properties.contentMD5 ? Buffer.from(properties.contentMD5).toString('base64') : undefined,
        blobType: properties.blobType,
        accessTier: properties.accessTier,
        createdOn: properties.createdOn?.toISOString(),
        lastModified: properties.lastModified?.toISOString(),
        metadata: properties.metadata ?? {},
      };
    });
  }

  /** Reemplaza la metadata completa del blob (blobClient.setMetadata). */
  async setMetadata(container: string, name: string, metadata: Record<string, string>) {
    for (const [key, value] of Object.entries(metadata)) {
      if (!METADATA_KEY.test(key)) throw new BadRequestException(`Metadata key "${key}" must be a valid identifier (letters, digits, _; not starting with a digit)`);
      if (typeof value !== 'string') throw new BadRequestException(`Metadata "${key}" must be a string`);
    }
    const blob = (await this.existingContainer(container)).getBlobClient(this.blobName(name));
    await this.guard(() => blob.setMetadata(metadata));
    this.changed(container, 'metadata', [name]);
    return this.properties(container, name);
  }

  async createTextBlob(container: string, name: string, content: string, contentType = 'text/plain') {
    const client = await this.existingContainer(container);
    const body = Buffer.from(content, 'utf8');
    await this.guard(() =>
      client.getBlockBlobClient(this.blobName(name)).upload(body, body.length, { blobHTTPHeaders: { blobContentType: contentType } }),
    );
    this.changed(container, 'created', [name]);
    return { name, size: body.length };
  }

  /** Subida en streaming (multipart -> uploadStream), sin cargar los archivos en memoria. */
  async upload(container: string, request: IncomingMessage, options: StreamUploadOptions): Promise<UploadedBlob[]> {
    const client = await this.existingContainer(container);
    const uploaded = await this.guard(() => streamUpload(request, client, options));
    this.changed(container, 'uploaded', uploaded.map((blob) => blob.name));
    return uploaded;
  }

  async deleteBlob(container: string, name: string): Promise<void> {
    const blob = (await this.existingContainer(container)).getBlobClient(this.blobName(name));
    await this.guard(() => blob.delete());
    this.changed(container, 'deleted', [name]);
  }

  /** Borrado en lote con concurrencia limitada; informa el resultado de cada blob. */
  async deleteBlobs(container: string, names: string[]) {
    const client = await this.existingContainer(container);
    const deleted: string[] = [];
    const failed: Array<{ name: string; error: string }> = [];
    const queue = [...new Set(names)];
    const worker = async () => {
      for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
        try {
          await client.getBlobClient(this.blobName(name)).delete();
          deleted.push(name);
        } catch (error) {
          failed.push({ name, error: error instanceof Error ? error.message : String(error) });
        }
      }
    };
    await Promise.all(Array.from({ length: DELETE_CONCURRENCY }, worker));
    if (deleted.length) this.changed(container, 'deleted', deleted);
    return { deleted, failed };
  }

  /** URL de solo lectura con SAS (1 h), apuntando al host que ve el navegador. */
  async sasUrl(container: string, name: string): Promise<{ url: string; expiresOn: string }> {
    const blob = (await this.existingContainer(container)).getBlobClient(this.blobName(name));
    return this.guard(async () => {
      if (!(await blob.exists())) throw new NotFoundException(`Blob "${name}" was not found`);
      const expiresOn = new Date(Date.now() + 60 * 60 * 1000);
      const sas = await blob.generateSasUrl({ permissions: BlobSASPermissions.parse('r'), expiresOn });
      const internal = new URL(sas);
      const accountPath = `/${blob.accountName}`;
      const blobPath = internal.pathname.startsWith(accountPath) ? internal.pathname.slice(accountPath.length) : internal.pathname;
      return { url: `${this.publicBlobEndpoint}${blobPath}${internal.search}`, expiresOn: expiresOn.toISOString() };
    });
  }

  // ---------------------------------------------------------------- helpers

  /** URL vista desde el navegador (host público de la configuración). */
  private publicUrl(path: string): string {
    return `${this.publicBlobEndpoint}/${path}`;
  }

  async existingContainer(name: string): Promise<ContainerClient> {
    if (typeof name !== 'string' || !CONTAINER_NAME.test(name)) throw new BadRequestException('Invalid container name');
    const client = this.client.getContainerClient(name);
    const exists = await this.guard(() => client.exists());
    if (!exists) throw new NotFoundException(`Container "${name}" was not found`);
    return client;
  }

  blobName(name: unknown): string {
    if (typeof name !== 'string' || name.length === 0 || name.length > 1024) throw new BadRequestException('Query parameter "name" is required');
    return name;
  }

  async guard<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof RestError) {
        if (error.statusCode === 404) throw new NotFoundException(error.message);
        if (error.statusCode && error.statusCode < 500) throw new BadRequestException(error.message);
      }
      if (error instanceof Error && 'code' in error && ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT'].includes(String(error.code))) {
        throw new ServiceUnavailableException(`Azurite is not reachable (${String(error.code)})`);
      }
      throw error;
    }
  }
}
