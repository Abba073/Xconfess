# Contract Error Codes: Quick Reference for Developers

## TL;DR

✅ All contract errors now have stable, documented numeric codes  
✅ Backend can distinguish retryable from terminal failures  
✅ Zero breaking changes — fully backward compatible  

## Using Contract Errors in Backend

### 1. Check if Error is Retryable

```typescript
import { isRetryableContractError } from '@stellar/utils/stellar-contract-errors';

if (isRetryableContractError(errorCode)) {
  // Retry with exponential backoff
  await retryWithBackoff(() => invokeContract(...));
} else {
  // Fail immediately
  throw new BadRequestException('Invalid input');
}
```

### 2. Get HTTP Status Code

```typescript
import { getHttpStatusForContractError } from '@stellar/utils/stellar-contract-errors';

const status = getHttpStatusForContractError(errorCode);
res.status(status).json({ error: 'Failed' });

// Retryable errors → 503
// Authorization errors → 403
// Not found → 404
// Conflicts → 409
// Other terminal → 400
```

### 3. Calculate Retry Delay

```typescript
import { getRetryDelayMs } from '@stellar/utils/stellar-contract-errors';

const delayMs = getRetryDelayMs(errorCode, attemptNumber);
// Exponential backoff with jitter automatically applied
await sleep(delayMs);
```

### 4. Get Error Message

```typescript
import { getContractErrorMessage } from '@stellar/utils/stellar-contract-errors';

const message = getContractErrorMessage(errorCode);
// "Unauthorized" or "Rate Limited" etc.
```

## Common Error Codes

| Code | Name | Retryable? | HTTP Status | When |
|------|------|-----------|------------|------|
| 1000 | UNAUTHORIZED | ❌ | 403 | User not authorized |
| 1002 | INVALID_INPUT | ❌ | 400 | Invalid data |
| 1003 | OVERFLOW | ✅ | 503 | Math overflow, retry later |
| 1004 | COOLDOWN_ACTIVE | ✅ | 503 | Must wait, retry later |
| 2000 | CONFESSION_EXISTS | ❌ | 409 | Already created |
| 6001 | INVALID_TIP_AMOUNT | ❌ | 400 | Tip ≤ 0 |
| 6006 | CONTRACT_PAUSED | ✅ | 503 | Paused, will resume |
| 6007 | RATE_LIMITED | ✅ | 503 | Too many tips, retry later |

**Full list:** See `CONTRACT_ERROR_CODES.md`

## Contract Receipt Verification Troubleshooting

Use this guide to diagnose receipt verification failures without exposing secrets or mutating chain state. All commands below are read-only.

### Public Receipt Fields

A contract receipt is safe to inspect when it contains only public fields:

| Field | Meaning |
|-------|---------|
| `transactionHash` | Stellar transaction hash for the invocation |
| `networkPassphrase` | Network the transaction was submitted to |
| `contractId` | Deployed contract address |
| `method` | Contract method invoked |
| `status` | Transaction status (`SUCCESS`, `FAILED`, `NOT_FOUND`) |
| `ledger` | Ledger sequence containing the transaction |
| `createdAt` | Receipt timestamp |
| `errorCode` | Optional contract error code (see table above) |

Never include private keys, signed XDR envelopes, seed phrases, or auth tokens in receipts, logs, or support tickets.

### Safe Read-Only Verification Steps

1. Confirm the receipt has the required public fields and a valid `transactionHash` format.
2. Confirm `networkPassphrase` matches the expected network (e.g. testnet vs. mainnet).
3. Query the transaction status read-only:

```bash
# Read-only: fetch transaction status from Horizon
curl -s "https://horizon-testnet.stellar.org/transactions/<transactionHash>"
```

4. Confirm `contractId` and `method` match the expected contract invocation.
5. If `status` is `NOT_FOUND`, wait for finality and re-check; do not resubmit blindly.

### User-Safe Failure Meanings

| Symptom | Likely Cause | User-Safe Meaning |
|---------|--------------|-------------------|
| Missing/invalid fields, bad hash format | Malformed receipt | The receipt is incomplete or corrupted; request a fresh receipt. |
| `networkPassphrase` mismatch | Wrong network | The receipt belongs to a different network; verify you are on the intended network. |
| `status` is `NOT_FOUND` or ledger not yet final | Pending finality | The transaction is still confirming; wait and re-check. |
| RPC/Horizon timeout or 5xx | Unavailable RPC service | The RPC service is temporarily unavailable; retry with backoff. |
| `errorCode` 1000 (`UNAUTHORIZED`) | Authorization failure | The action was not authorized; check permissions. |
| `errorCode` 6006 (`CONTRACT_PAUSED`) / 6007 (`RATE_LIMITED`) | Retryable contract state | The contract is paused or rate limited; retry later. |

### Retry and Failure Behavior

- Retry only retryable conditions (pending finality, unavailable RPC, retryable error codes) using exponential backoff with jitter.
- Do not retry malformed receipts, wrong-network receipts, or terminal authorization errors.
- Treat repeated RPC failures as an availability incident and surface a user-safe message rather than raw errors.

## Integration Examples

### Retry Pattern
```typescript
async function invokeWithRetry(contract, method, args, maxAttempts = 3) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await contract[method](...args);
    } catch (error) {
      const code = extractErrorCode(error);
      if (!isRetryableContractError(code)) throw error;
      if (attempt < maxAttempts - 1) {
        await sleep(getRetryDelayMs(code, attempt));
      }
    }
  }
}
```

### Circuit Breaker Pattern
```typescript
const breaker = {
  failures: 0,
  threshold: 5,
  isOpen: false,
  recordFailure(code) {
    if (isRetryableContractError(code)) {
      this.failures++;
    } else {
      this.isOpen = true; // Terminal errors open immediately
    }
    if (this.failures >= this.threshold) this.isOpen = true;
  }
};
```

### API Error Response
```typescript
try {
  result = await stellarService.invokeContract(...);
  res.json(result);
} catch (error) {
  const code = extractErrorCode(error);
  res.status(getHttpStatusForContractError(code)).json({
    error: getContractErrorMessage(code),
    code,
    retryable: isRetryableContractError(code),
  });
}
```

## Adding New Errors (Future)

1. Choose unused code in appropriate range (see `CONTRACT_ERROR_CODES.md`)
2. Add to contract error enum
3. Map in `.code()` method
4. Add classification in `.classification()` method
5. Update tests
6. Document in `CONTRACT_ERROR_CODES.md`

**Do NOT change existing error codes** — they're part of the public interface!

## Version Info

- **ERROR_REGISTRY_VERSION:** 1 (stable)
- **Last Updated:** 2026-04-24
- **Status:** Production Ready

## Questions?

- See full docs: `CONTRACT_ERROR_CODES.md`
- Check implementation: `stellar-contract-errors.ts`
- Run tests: `npm run backend:test`
