import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import type { ContainerClient } from '@azure/storage-blob';
import busboy from 'busboy';
import type { IncomingMessage } from 'node:http';

/** Bloques de 4 MB con 4 en vuelo: como mucho ~16 MB en memoria por archivo, sea cual sea su tamaño. */
const BLOCK_SIZE = 4 * 1024 * 1024;
const MAX_BUFFERS = 4;
export const MAX_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_FILES = 50;

export interface StreamUploadOptions {
  /** Carpeta virtual de destino ("year/month/day/"). */
  prefix?: string;
  /** Nombre exacto: reemplaza ese blob (solo con un archivo). */
  replaceName?: string;
}

export interface UploadedBlob {
  name: string;
  size: number;
  contentType: string;
}

function blobNameFor(fileName: string, options: StreamUploadOptions): string {
  if (options.replaceName) return options.replaceName;
  const prefix = (options.prefix ?? '').replace(/^\/+/, '');
  const name = `${prefix && !prefix.endsWith('/') ? `${prefix}/` : prefix}${fileName.replace(/\\/g, '/').split('/').pop() ?? fileName}`;
  if (!name || name.length > 1024 || name.split('/').some((part) => part === '..')) throw new BadRequestException(`Invalid blob name "${name}"`);
  return name;
}

/**
 * Sube los archivos de un multipart/form-data directamente a Azurite: cada parte se canaliza a
 * blockBlobClient.uploadStream sin pasar por disco ni cargar el archivo completo en RAM.
 */
export function streamUpload(request: IncomingMessage, container: ContainerClient, options: StreamUploadOptions): Promise<UploadedBlob[]> {
  return new Promise((resolve, reject) => {
    let parser: busboy.Busboy;
    try {
      parser = busboy({ headers: request.headers, limits: { files: MAX_FILES, fileSize: MAX_FILE_BYTES } });
    } catch {
      reject(new BadRequestException('Expected a multipart/form-data body'));
      return;
    }

    const uploads: Array<Promise<UploadedBlob>> = [];
    let failure: Error | null = null;
    const fail = (error: Error) => {
      failure ??= error;
      request.unpipe(parser);
      request.resume();
    };

    parser.on('file', (_field, stream, info) => {
      if (failure) return stream.resume();
      if (options.replaceName && uploads.length > 0) {
        fail(new BadRequestException('Replace accepts exactly one file'));
        return stream.resume();
      }
      let name: string;
      try {
        name = blobNameFor(info.filename || 'upload.bin', options);
      } catch (error) {
        fail(error as Error);
        return stream.resume();
      }
      const contentType = info.mimeType || 'application/octet-stream';
      let size = 0;
      stream.on('data', (chunk: Buffer) => (size += chunk.length));
      stream.on('limit', () => fail(new PayloadTooLargeException(`${name} is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`)));
      uploads.push(
        container
          .getBlockBlobClient(name)
          .uploadStream(stream, BLOCK_SIZE, MAX_BUFFERS, { blobHTTPHeaders: { blobContentType: contentType } })
          .then(() => ({ name, size, contentType })),
      );
    });
    parser.on('filesLimit', () => fail(new PayloadTooLargeException(`At most ${MAX_FILES} files per upload`)));
    parser.on('error', (error: Error) => fail(new BadRequestException(error.message)));
    parser.on('close', () => {
      Promise.all(uploads)
        .then((uploaded) => {
          if (failure) reject(failure);
          else if (uploaded.length === 0) reject(new BadRequestException('No files received'));
          else resolve(uploaded);
        })
        .catch((error: unknown) => reject(failure ?? error));
    });
    request.pipe(parser);
  });
}
