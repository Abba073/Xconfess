import { ServiceUnavailableException } from '@nestjs/common';

export const CONTRACT_PAUSED_API_CODE = 'CONTRACT_PAUSED';
export const CONTRACT_PAUSED_API_MESSAGE =
  'This action is temporarily unavailable while the contract is paused. Please try again later.';

/**
 * Detect the anchor contract's stable `ContractPaused` error across Soroban
 * simulation and Horizon submission error shapes.
 */
export function isContractPausedError(error: unknown): boolean {
  const pending: unknown[] = [error];
  const visited = new Set<object>();

  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current === 'string') {
      if (
        /\bcontract[\s_-]*paused\b/i.test(current) ||
        /\bError\s*\(\s*Contract\s*,\s*#?\s*12\s*\)/i.test(current) ||
        /\bContractError\s*\(\s*#?\s*12\s*\)/i.test(current) ||
        /\bcontract(?:\s+error)?\s*[:(]\s*#?12\b/i.test(current)
      ) {
        return true;
      }
      continue;
    }

    if (!current || typeof current !== 'object' || visited.has(current)) {
      continue;
    }
    visited.add(current);

    const record = current as Record<string, unknown>;
    if (record.code === CONTRACT_PAUSED_API_CODE) {
      return true;
    }
    if (typeof record.getResponse === 'function') {
      try {
        pending.push((record.getResponse as () => unknown).call(current));
      } catch {
        // Continue examining the ordinary error fields when no response exists.
      }
    }
    for (const key of [
      'message',
      'error',
      'detail',
      'title',
      'name',
      'result_xdr',
      'resultXdr',
      'extras',
      'data',
      'response',
      'cause',
    ]) {
      if (record[key] !== undefined) {
        pending.push(record[key]);
      }
    }

    const response = record.response as Record<string, unknown> | undefined;
    const data = record.data as Record<string, unknown> | undefined;
    const body = response?.data as Record<string, unknown> | undefined;
    for (const nested of [data?.extras, body?.extras]) {
      if (nested !== undefined) {
        pending.push(nested);
      }
    }

    if (Number(record.contractErrorCode) === 12) {
      return true;
    }

    const errorCode = record.code ?? record.errorCode;
    const errorType = record.type ?? record.kind ?? record.errorType;
    if (
      Number(errorCode) === 12 &&
      typeof errorType === 'string' &&
      /contract/i.test(errorType)
    ) {
      return true;
    }
  }

  return false;
}

export function createContractPausedApiError(): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: CONTRACT_PAUSED_API_CODE,
    message: CONTRACT_PAUSED_API_MESSAGE,
    retryable: true,
  });
}

export function isContractPausedApiError(error: unknown): boolean {
  const record = error as {
    getResponse?: () => unknown;
  };
  if (typeof record?.getResponse !== 'function') {
    return false;
  }
  const response = record.getResponse();
  return (
    typeof response === 'object' &&
    response !== null &&
    (response as { code?: unknown }).code === CONTRACT_PAUSED_API_CODE
  ) || isContractPausedError(error);
}
