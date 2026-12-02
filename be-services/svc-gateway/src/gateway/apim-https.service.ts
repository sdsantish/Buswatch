import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { createServer, type Server } from 'node:https';
import { ensureLocalTls } from '@buswatch/shared-backend';
import { GatewayConfigService, type GatewayConfig } from './gateway.config.js';

/**
 * The local APIM (/apim/...) also over HTTPS, with a certificate from the Buswatch local CA (localhost,
 * host.docker.internal, *.localtest.me). It serves the same Express app as the HTTP port, so policies,
 * raw body and the traffic log are identical; any path outside /apim answers 404.
 * For clients that, as in Azure, refuse a non-https gateway URL.
 */
@Injectable()
export class ApimHttpsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ApimHttpsService.name);
  private server?: Server;
  private error?: string;
  private handler?: RequestListener;

  constructor(
    private readonly hot: GatewayConfigService,
    private readonly adapterHost: HttpAdapterHost,
  ) {
    hot.onChange((next, previous) => (this.handler ? this.apply(next, previous) : undefined));
  }

  async onApplicationBootstrap(): Promise<void> {
    // The Express instance has its middlewares and routes only once the application is initialized.
    const app = this.adapterHost.httpAdapter?.getInstance?.() as RequestListener | undefined;
    if (typeof app !== 'function') {
      this.error = 'HTTP adapter is not Express';
      return;
    }
    this.handler = (req: IncomingMessage, res: ServerResponse) => {
      if (!/^\/apim(\/|\?|$)/.test(req.url ?? '')) {
        res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ statusCode: 404, message: 'Only /apim is served over HTTPS' }));
        return;
      }
      app(req, res);
    };
    await this.apply(this.hot.config);
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  status() {
    const config = this.hot.config;
    return { enabled: config.apimHttpsEnabled, listening: Boolean(this.server), error: this.error, url: `https://localhost:${config.apimHttpsPort}/apim/` };
  }

  private async apply(next: GatewayConfig, previous?: GatewayConfig): Promise<void> {
    if (previous && this.server && previous.apimHttpsEnabled === next.apimHttpsEnabled && previous.apimHttpsPort === next.apimHttpsPort) return;
    await this.stop();
    if (!next.apimHttpsEnabled || !this.handler) return;
    const tls = await ensureLocalTls();
    const server = createServer({ cert: tls.certPem, key: tls.keyPem }, this.handler);
    await new Promise<void>((done) => {
      server.once('error', (error: NodeJS.ErrnoException) => {
        this.error = error.code === 'EADDRINUSE' ? `Port ${next.apimHttpsPort} is already in use` : error.message;
        this.logger.warn(`APIM HTTPS could not listen: ${this.error}`);
        done();
      });
      server.listen(next.apimHttpsPort, () => {
        this.server = server;
        this.error = undefined;
        this.logger.log(`APIM (HTTPS) on https://localhost:${next.apimHttpsPort}/apim/`);
        done();
      });
    });
  }

  private async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (!server) return;
    await new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  }
}
