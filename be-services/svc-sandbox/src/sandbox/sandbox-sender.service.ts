import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { HttpRequestDto } from './sandbox.dto.js';
import { describeError, environmentVars, executeRequest, prepareRequest, toCurl } from './http-request.js';
import { EMPTY_CONTEXT, type TemplateContext } from './matching.js';
import { SandboxConfigService } from './sandbox.config.js';
import { SandboxLogService, bodyPreview, type TrafficEntry } from './sandbox-log.service.js';
import { SandboxStateService } from './sandbox-state.service.js';

export interface SendOptions {
  requestId?: string;
  /** Environment whose variables apply; undefined = the active one. */
  environmentId?: string;
  /** Mocked request a callback answers to: its templates see it as {{request.*}}. */
  context?: TemplateContext;
  /** What sent it: the request name, or "callback · <scenario>". */
  source?: string;
}

/** Sends Sandbox requests from the backend (no CORS) and records each exchange in the traffic log. */
@Injectable()
export class SandboxSenderService {
  private readonly logger = new Logger(SandboxSenderService.name);

  constructor(
    private readonly state: SandboxStateService,
    private readonly log: SandboxLogService,
    private readonly hot: SandboxConfigService,
  ) {}

  async send(request: HttpRequestDto, options: SendOptions = {}): Promise<TrafficEntry> {
    const integration = this.state.get().integrations.find((item) => item.id === request.integrationId);
    const environment = options.environmentId ? this.state.environment(options.environmentId) : this.state.activeEnvironment();
    const prepared = prepareRequest(request, environmentVars(environment), options.context ?? EMPTY_CONTEXT);
    const entry: TrafficEntry = {
      id: randomUUID(),
      at: new Date().toISOString(),
      direction: 'outbound',
      integrationId: integration?.id,
      namespace: integration?.namespace,
      method: prepared.method,
      url: prepared.url,
      status: 0,
      durationMs: 0,
      source: options.source ?? request.name,
      requestId: options.requestId,
      environment: environment?.name,
      unresolved: prepared.unresolved.length ? prepared.unresolved : undefined,
      curl: toCurl(prepared, request.settings.verifyTls),
      requestHeaders: prepared.headers,
      requestBody: prepared.body,
    };
    const started = performance.now();
    try {
      if (!/^https?:\/\/[^\s/]+/i.test(prepared.url)) {
        throw Object.assign(new Error(`URL must be http(s) after variables: ${prepared.url}${prepared.unresolved.length ? ` (unresolved: ${prepared.unresolved.join(', ')})` : ''}`), { code: 'EINVALIDURL' });
      }
      const result = await executeRequest(prepared, {
        timeoutMs: request.settings.timeoutMs ?? this.hot.config.dispatchTimeoutMs,
        followRedirects: request.settings.followRedirects,
        verifyTls: request.settings.verifyTls,
      });
      Object.assign(entry, {
        status: result.status,
        statusText: result.statusText,
        httpVersion: result.httpVersion,
        durationMs: result.timings.totalMs,
        firstByteMs: result.timings.firstByteMs,
        sizeBytes: result.body.length,
        truncated: result.truncated || undefined,
        redirects: result.redirects.length ? result.redirects : undefined,
        remoteAddress: result.remoteAddress,
        responseHeaders: result.headers,
        responseBody: bodyPreview(result.body, result.headers['content-type'], 5 * 1024 * 1024),
      });
    } catch (error) {
      Object.assign(entry, { durationMs: Math.round(performance.now() - started), error: (error as { code?: string }).code === 'EINVALIDURL' ? (error as Error).message : describeError(error, prepared.url) });
    }
    this.log.add(entry);
    return entry;
  }

  /** Fires a scenario's callbacks after its response, each after its delay; failures only reach the log. */
  fireCallbacks(callbacks: Array<{ requestId: string; delayMs: number }> | undefined, context: TemplateContext, scenarioName: string): void {
    for (const callback of callbacks ?? []) {
      setTimeout(() => {
        const request = this.state.get().requests.find((item) => item.id === callback.requestId);
        if (!request) return;
        this.send(request, { requestId: request.id, context, source: `callback · ${scenarioName} → ${request.name}` }).catch((error: unknown) => this.logger.warn(`Callback ${request.name} failed: ${String(error)}`));
      }, callback.delayMs);
    }
  }
}
