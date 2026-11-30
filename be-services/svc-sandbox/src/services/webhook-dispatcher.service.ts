import { Injectable } from '@nestjs/common'
import { createHmac } from 'crypto'
import axios from 'axios'
import { v4 as uuidv4 } from 'crypto'
import { TrafficLog, WebhookTemplate } from '../types'
import { HotConfigService } from './hot-config.service'

@Injectable()
export class WebhookDispatcherService {
  constructor(private hotConfig: HotConfigService) {}

  async dispatchWebhook(
    template: WebhookTemplate,
    payloadOverrides?: Record<string, any>,
  ): Promise<{ statusCode: number; latencyMs: number; body: any; headers: Record<string, any> }> {
    const payload = { ...template.payload, ...payloadOverrides }
    const headers = { ...template.headers }

    if (template.hmacSecret) {
      const signature = createHmac('sha256', template.hmacSecret)
        .update(JSON.stringify(payload))
        .digest('hex')
      headers['X-Signature'] = `sha256=${signature}`
    }

    headers['Content-Type'] = 'application/json'

    const startTime = Date.now()
    try {
      const response = await axios({
        method: template.method.toLowerCase(),
        url: template.targetUrl,
        data: payload,
        headers,
        timeout: 30000,
      })

      const latencyMs = Date.now() - startTime

      const log: TrafficLog = {
        id: uuidv4().toString(),
        timestamp: new Date(),
        direction: 'outbound',
        namespace: template.namespace,
        method: template.method,
        path: template.targetUrl,
        statusCode: response.status,
        latencyMs,
        requestHeaders: headers,
        requestBody: payload,
        responseHeaders: response.headers,
        responseBody: response.data,
      }

      await this.hotConfig.addTrafficLog(log)

      return {
        statusCode: response.status,
        latencyMs,
        body: response.data,
        headers: response.headers,
      }
    } catch (error: any) {
      const latencyMs = Date.now() - startTime

      const log: TrafficLog = {
        id: uuidv4().toString(),
        timestamp: new Date(),
        direction: 'outbound',
        namespace: template.namespace,
        method: template.method,
        path: template.targetUrl,
        statusCode: error.response?.status || 0,
        latencyMs,
        requestHeaders: headers,
        requestBody: payload,
        responseHeaders: error.response?.headers || {},
        responseBody: error.response?.data || { error: error.message },
      }

      await this.hotConfig.addTrafficLog(log)

      throw {
        statusCode: error.response?.status || 500,
        latencyMs,
        body: error.response?.data || { error: error.message },
        headers: error.response?.headers || {},
      }
    }
  }
}
