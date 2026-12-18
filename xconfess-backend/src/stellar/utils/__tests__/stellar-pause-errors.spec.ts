import {
  CONTRACT_PAUSED_API_CODE,
  CONTRACT_PAUSED_API_MESSAGE,
  createContractPausedApiError,
  isContractPausedApiError,
  isContractPausedError,
} from '../stellar-pause-errors';
import { TransactionBuilderService } from '../../transaction-builder.service';

describe('Stellar pause errors', () => {
  it('recognizes Soroban contract pause diagnostics from reads and submissions', () => {
    expect(isContractPausedError('HostError: Error(Contract, #12)')).toBe(true);
    expect(
      isContractPausedError({
        response: {
          data: {
            error: 'ContractPaused',
          },
        },
      }),
    ).toBe(true);
    expect(isContractPausedError(new Error('Invalid contract input'))).toBe(
      false,
    );
  });

  it('exposes a stable retryable response without forwarding diagnostic text', () => {
    const rawDiagnostic =
      'HostError: Error(Contract, #12); XDR: AAAAAgAAAAA=';
    const apiError = createContractPausedApiError();
    const response = apiError.getResponse() as Record<string, unknown>;

    expect(apiError.getStatus()).toBe(503);
    expect(response).toEqual({
      code: CONTRACT_PAUSED_API_CODE,
      message: CONTRACT_PAUSED_API_MESSAGE,
      retryable: true,
    });
    expect(JSON.stringify(response)).not.toContain(rawDiagnostic);
    expect(isContractPausedApiError(apiError)).toBe(true);
  });

  it('does not retry a paused transaction submission', async () => {
    const diagnostic =
      'HostError: Error(Contract, #12); XDR: AAAAAgAAAAA=';
    const submitTransaction = jest.fn().mockRejectedValue({
      response: { data: { error: diagnostic } },
    });
    const builder = Object.create(TransactionBuilderService.prototype) as any;
    builder.stellarConfig = {
      getServer: () => ({ submitTransaction }),
    };

    let thrown: any;
    try {
      await builder.submitTransactionInternal({}, 4, 1, 8);
    } catch (error) {
      thrown = error;
    }

    expect(submitTransaction).toHaveBeenCalledTimes(1);
    expect(thrown?.getStatus()).toBe(503);
    expect(thrown?.getResponse()).toEqual({
      code: CONTRACT_PAUSED_API_CODE,
      message: CONTRACT_PAUSED_API_MESSAGE,
      retryable: true,
    });
    expect(JSON.stringify(thrown?.getResponse())).not.toContain('AAAAAgAAAAA=');
  });
});
