import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ContractReadHealthDetail {
  status: 'up' | 'degraded';
  mode: 'read_only' | 'disabled';
  reason?: 'not_configured' | 'rpc_unavailable' | 'rpc_not_healthy';
}

@Injectable()
export class ContractReadHealthIndicator {
  private readonly logger = new Logger(ContractReadHealthIndicator.name);

  constructor(private readonly config: ConfigService) {}

  async isHealthy(
    key = 'contract_read',
  ): Promise<Record<string, ContractReadHealthDetail>> {
    const rawEndpoints =
      this.config.get<string>('STELLAR_RPC_URLS') ??
      this.config.get<string>('STELLAR_RPC_URL') ??
      '';
    const endpoints = rawEndpoints
      .split(',')
      .map((endpoint) => endpoint.trim())
      .filter(Boolean);

    if (endpoints.length === 0) {
      return {
        [key]: {
          status: 'up',
          mode: 'disabled',
          reason: 'not_configured',
        },
      };
    }

    let receivedHealthResponse = false;
    for (const endpoint of endpoints) {
      try {
        const url = new URL(endpoint);
        if (!['http:', 'https:'].includes(url.protocol)) {
          continue;
        }
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'getHealth',
          }),
          signal: AbortSignal.timeout(2_000),
        });
        if (!response.ok) {
          continue;
        }
        const body: unknown = await response.json();
        if (
          body &&
          typeof body === 'object' &&
          'result' in body &&
          body.result &&
          typeof body.result === 'object' &&
          'status' in body.result
        ) {
          receivedHealthResponse = true;
          if (body.result.status === 'healthy') {
            return { [key]: { status: 'up', mode: 'read_only' } };
          }
        }
      } catch {
        this.logger.warn('Stellar read health check failed for an endpoint.');
      }
    }

    return {
      [key]: {
        status: 'degraded',
        mode: 'read_only',
        reason: receivedHealthResponse ? 'rpc_not_healthy' : 'rpc_unavailable',
      },
    };
  }
}
