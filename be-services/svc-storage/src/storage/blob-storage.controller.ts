import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { BlobStorageService } from './blob-storage.service.js';
import { BulkDeleteDto, CreateContainerDto, HeadBytesQueryDto, ListLevelQueryDto, SetMetadataDto, TextBlobDto } from './storage.dto.js';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** Los nombres de blob van en query (?name=) porque pueden contener "/". */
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
  createContainer(@Body() body: CreateContainerDto) {
    return this.blobs.createContainer(body.name, body.publicAccess);
  }

  @Get('containers/:container')
  containerInfo(@Param('container') container: string) {
    return this.blobs.containerInfo(container);
  }

  @Delete('containers/:container')
  @HttpCode(204)
  async deleteContainer(@Param('container') container: string) {
    await this.blobs.deleteContainer(container);
  }

  /** Un nivel de la jerarquía virtual (carpetas + blobs) con paginación. */
  @Get('containers/:container/list')
  listLevel(@Param('container') container: string, @Query() query: ListLevelQueryDto) {
    return this.blobs.listLevel(container, query.prefix ?? '', query.cursor, query.pageSize);
  }

  @Post('containers/:container/blobs')
  @UseInterceptors(FilesInterceptor('files', 20, { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async upload(@Param('container') container: string, @UploadedFiles() files: Express.Multer.File[]) {
    return { uploaded: await this.blobs.upload(container, files) };
  }

  /** Crea un blob desde texto (sin archivo local). */
  @Post('containers/:container/blob/text')
  createText(@Param('container') container: string, @Body() body: TextBlobDto) {
    return this.blobs.createTextBlob(container, body.name, body.content, body.contentType);
  }

  @Post('containers/:container/blobs/delete')
  @HttpCode(200)
  bulkDelete(@Param('container') container: string, @Body() body: BulkDeleteDto) {
    return this.blobs.deleteBlobs(container, body.names);
  }

  @Get('containers/:container/blob')
  async download(
    @Param('container') container: string,
    @Query('name') name: string,
    @Query('download') download: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const blob = await this.blobs.download(container, name);
    const fileName = name.split('/').pop() ?? name;
    response.setHeader('Content-Disposition', `${download === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    return new StreamableFile(blob.stream, { type: blob.contentType, length: blob.contentLength });
  }

  @Get('containers/:container/blob/properties')
  properties(@Param('container') container: string, @Query('name') name: string) {
    return this.blobs.properties(container, name);
  }

  @Put('containers/:container/blob/metadata')
  setMetadata(@Param('container') container: string, @Query('name') name: string, @Body() body: SetMetadataDto) {
    return this.blobs.setMetadata(container, name, body.metadata);
  }

  @Get('containers/:container/blob/bytes')
  headBytes(@Param('container') container: string, @Query() query: HeadBytesQueryDto) {
    return this.blobs.headBytes(container, query.name, query.count);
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
