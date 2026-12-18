import { ConfigService } from '@nestjs/config';
import { ContractReadHealthIndicator } from './contract-read.health';

describe('ContractReadHealthIndicator', () => {
  const fetchMock = jest.fn<typeof fetch>();
  const config = {
    get: jest.fn(),
  };
  let indicator: ContractReadHealthIndicator;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(global, 'fetch').mockImplementation(fetchMock);
    config.get.mockReturnValue('https://rpc-a.example,https://rpc-b.example');
    indicator = new ContractReadHealthIndicator(config as ConfigService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('reports an unavailable read RPC with a stable reason and no endpoint details', async () => {
    fetchMock.mockRejectedValue(new Error('request failed'));

    await expect(indicator.isHealthy()).resolves.toEqual({
      contract_read: {
        status: 'degraded',
        mode: 'read_only',
        reason: 'rpc_unavailable',
      },
    });
  });

  it('bounds RPC requests with a timeout signal', async () => {
    fetchMock.mockImplementationOnce(async (_url, init) => {
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    });
    fetchMock.mockRejectedValueOnce(new Error('second endpoint unavailable'));

    await expect(indicator.isHealthy()).resolves.toMatchObject({
      contract_read: { status: 'degraded', reason: 'rpc_unavailable' },
    });
  });

  it('recovers after an RPC outage', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('first endpoint unavailable'))
      .mockRejectedValueOnce(new Error('second endpoint unavailable'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ result: { status: 'healthy' } }), {
          status: 200,
        }),
      );

    await expect(indicator.isHealthy()).resolves.toMatchObject({
      contract_read: { status: 'degraded', reason: 'rpc_unavailable' },
    });
    await expect(indicator.isHealthy()).resolves.toEqual({
      contract_read: { status: 'up', mode: 'read_only' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('marks read checks disabled when no RPC endpoint is configured', async () => {
    config.get.mockReturnValue('');

    await expect(indicator.isHealthy()).resolves.toEqual({
      contract_read: {
        status: 'up',
        mode: 'disabled',
        reason: 'not_configured',
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
