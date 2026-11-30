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
  Req,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { BlobStorageService } from './blob-storage.service.js';
import { AzuriteProvisionerService } from './azurite-provisioner.service.js';
import { BulkDeleteDto, CreateContainerDto, HeadBytesQueryDto, ListLevelQueryDto, SetMetadataDto, TextBlobDto } from './storage.dto.js';

/** Los nombres de blob van en query (?name=) porque pueden contener "/". */
@Controller('api/storage')
export class BlobStorageController {
  constructor(
    private readonly blobs: BlobStorageService,
    private readonly azurite: AzuriteProvisionerService,
  ) {}

  @Get('status')
  status() {
    return this.blobs.status();
  }

  /**
   * "Spin Up Azurite": arranca o crea el contenedor (o docker compose), espera a que el servicio
   * Blob responda y aplica CORS. El progreso llega por la sala "storage".
   */
  @Post('ensure-up')
  @HttpCode(200)
  ensureUp() {
    return this.azurite.ensureUp();
  }

  @Get('cors')
  cors() {
    return this.azurite.currentCors();
  }

  @Post('cors')
  @HttpCode(200)
  applyCors() {
    return this.azurite.applyCors();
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

  /**
   * multipart/form-data con uno o más archivos, en streaming hacia Azurite.
   * ?prefix=carpeta/ los sube bajo esa carpeta virtual; ?name=ruta reemplaza ese blob (un archivo).
   */
  @Post('containers/:container/blobs')
  async upload(
    @Param('container') container: string,
    @Query('prefix') prefix: string | undefined,
    @Query('name') replaceName: string | undefined,
    @Req() request: Request,
  ) {
    return { uploaded: await this.blobs.upload(container, request, { prefix, replaceName }) };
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
