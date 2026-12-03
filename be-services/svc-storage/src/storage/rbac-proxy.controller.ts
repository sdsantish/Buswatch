import { Controller, Delete, Get, HttpCode, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ensureLocalTls } from '@buswatch/shared-backend';
import { RbacProxyService } from './rbac-proxy.service.js';

/** State of the Storage RBAC proxy, its access log and the local CA the apps must trust. */
@Controller('api/storage/rbac-proxy')
export class RbacProxyController {
  constructor(private readonly proxy: RbacProxyService) {}

  @Get()
  async status() {
    const tls = await ensureLocalTls();
    return { ...this.proxy.status(), caPath: tls.caPath };
  }

  @Delete('log')
  @HttpCode(200)
  clear() {
    this.proxy.clearLog();
    return { ok: true };
  }

  @Get('ca.pem')
  async ca(@Res() res: Response) {
    const tls = await ensureLocalTls();
    res.setHeader('content-type', 'application/x-pem-file');
    res.setHeader('content-disposition', 'attachment; filename="buswatch-local-ca.pem"');
    res.send(tls.caPem);
  }
}
