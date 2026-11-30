import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { BlobStorageService } from './blob-storage.service.js';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

@Controller('api/storage')
export class BlobStorageController {
  constructor(private readonly blobs: BlobStorageService) {}

  @Get('status')
  status() {
    return this.blobs.status();
  }

  @Get('containers')
  listContainers() {
    return this.blobs.listContainers();
  }

  @Post('containers')
  async createContainer(@Body() body: { name: string }) {
    await this.blobs.createContainer(body?.name);
    return { name: body.name };
  }

  @Get('containers/:container/blobs')
  listBlobs(@Param('container') container: string) {
    return this.blobs.listBlobs(container);
  }

  @Post('containers/:container/blobs')
  @UseInterceptors(FilesInterceptor('files', 20, { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async upload(@Param('container') container: string, @UploadedFiles() files: Express.Multer.File[]) {
    return { uploaded: await this.blobs.upload(container, files) };
  }

  /** El nombre del blob va en query porque puede contener "/". */
  @Get('containers/:container/blob')
  async download(
    @Param('container') container: string,
    @Query('name') name: string,
    @Query('download') download: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const blob = await this.blobs.download(container, name);
    const fileName = name.split('/').pop() ?? name;
    response.setHeader(
      'Content-Disposition',
      `${download === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    return new StreamableFile(blob.stream, { type: blob.contentType, length: blob.contentLength });
  }

  @Delete('containers/:container/blob')
  @HttpCode(204)
  async deleteBlob(@Param('container') container: string, @Query('name') name: string) {
    await this.blobs.deleteBlob(container, name);
  }

  @Get('containers/:container/blob/url')
  sasUrl(@Param('container') container: string, @Query('name') name: string) {
    return this.blobs.sasUrl(container, name);
  }
}
