import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  BlobSASPermissions,
  RestError,
  type ContainerClient,
} from '@azure/storage-blob';
import type { Readable } from 'node:stream';
import { StorageConfigService } from './storage.config.js';

const CONTAINER_NAME = /^(?!.*--)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
const COUNT_CAP = 5000;

export interface ContainerSummary {
  name: string;
  lastModified?: string;
  blobCount: number;
  blobCountCapped: boolean;
}

export interface BlobSummary {
  name: string;
  size: number;
  lastModified?: string;
  contentType?: string;
}

@Injectable()
export class BlobStorageService {
  constructor(private readonly hot: StorageConfigService) {}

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

  async listContainers(): Promise<ContainerSummary[]> {
    return this.guard(async () => {
      const containers: ContainerSummary[] = [];
      for await (const container of this.client.listContainers()) {
        let blobCount = 0;
        for await (const page of this.client
          .getContainerClient(container.name)
          .listBlobsFlat()
          .byPage({ maxPageSize: 1000 })) {
          blobCount += page.segment.blobItems.length;
          if (blobCount >= COUNT_CAP) break;
        }
        containers.push({
          name: container.name,
          lastModified: container.properties.lastModified?.toISOString(),
          blobCount: Math.min(blobCount, COUNT_CAP),
          blobCountCapped: blobCount >= COUNT_CAP,
        });
      }
      return containers;
    });
  }

  async createContainer(name: string): Promise<void> {
    if (typeof name !== 'string' || !CONTAINER_NAME.test(name)) {
      throw new BadRequestException(
        'Container name must be 3-63 chars: lowercase letters, digits and single hyphens, starting and ending with a letter or digit',
      );
    }
    await this.guard(async () => {
      const response = await this.client.getContainerClient(name).createIfNotExists();
      if (!response.succeeded) throw new BadRequestException(`Container "${name}" already exists`);
    });
  }

  async listBlobs(container: string): Promise<BlobSummary[]> {
    const client = await this.existingContainer(container);
    return this.guard(async () => {
      const blobs: BlobSummary[] = [];
      for await (const blob of client.listBlobsFlat()) {
        blobs.push({
          name: blob.name,
          size: blob.properties.contentLength ?? 0,
          lastModified: blob.properties.lastModified?.toISOString(),
          contentType: blob.properties.contentType,
        });
        if (blobs.length >= COUNT_CAP) break;
      }
      return blobs;
    });
  }

  async upload(container: string, files: Express.Multer.File[]): Promise<string[]> {
    if (!files?.length) throw new BadRequestException('No files received');
    const client = await this.existingContainer(container);
    return this.guard(async () => {
      const names: string[] = [];
      for (const file of files) {
        const name = file.originalname;
        await client.getBlockBlobClient(name).uploadData(file.buffer, {
          blobHTTPHeaders: { blobContentType: file.mimetype || 'application/octet-stream' },
        });
        names.push(name);
      }
      return names;
    });
  }

  async download(container: string, name: string): Promise<{
    stream: Readable;
    contentType: string;
    contentLength?: number;
  }> {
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

  async deleteBlob(container: string, name: string): Promise<void> {
    const blob = (await this.existingContainer(container)).getBlobClient(this.blobName(name));
    await this.guard(() => blob.delete());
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
      const blobPath = internal.pathname.startsWith(accountPath)
        ? internal.pathname.slice(accountPath.length)
        : internal.pathname;
      return { url: `${this.publicBlobEndpoint}${blobPath}${internal.search}`, expiresOn: expiresOn.toISOString() };
    });
  }

  private async existingContainer(name: string): Promise<ContainerClient> {
    if (typeof name !== 'string' || !CONTAINER_NAME.test(name)) {
      throw new BadRequestException('Invalid container name');
    }
    const client = this.client.getContainerClient(name);
    const exists = await this.guard(() => client.exists());
    if (!exists) throw new NotFoundException(`Container "${name}" was not found`);
    return client;
  }

  private blobName(name: unknown): string {
    if (typeof name !== 'string' || name.length === 0 || name.length > 1024) {
      throw new BadRequestException('Query parameter "name" is required');
    }
    return name;
  }

  private async guard<T>(operation: () => Promise<T>): Promise<T> {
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
