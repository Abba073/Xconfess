# Stellar Integration Service (xConfess Backend)

## Overview
This module provides secure, robust, and testable integration with the Stellar blockchain and Soroban smart contracts for the xConfess backend.

## Operations Runbook
- For production support workflows, use:
  - [`docs/stellar-anchor-and-tipping-runbook.md`](../../../docs/stellar-anchor-and-tipping-runbook.md)
- This runbook covers:
  - Anchor/tip verification and reconciliation flow.
  - Pending, failed, and replay-safe handling.
  - Required incident evidence before manual intervention/refund decisions.

### Features
- Network switching (testnet/mainnet)
- Transaction building, signing, and verification
- Soroban contract invocation (anchor confessions, etc.)
- Secure key handling (never expose secrets)
- API endpoints for blockchain operations
- Comprehensive unit and integration tests

## API Endpoints

### Get Stellar Network Config
`GET /stellar/config`

Returns the configured network, Horizon/Soroban RPC URLs, and public Soroban contract IDs.
Unset contract IDs are `null`. This endpoint never returns `STELLAR_SERVER_SECRET` or deployer keys.

When `STELLAR_FEATURES_ENABLED=true`, bootstrap validation requires
`CONFESSION_ANCHOR_CONTRACT_ID`, `REPUTATION_BADGES_CONTRACT_ID`, and `TIPPING_SYSTEM_CONTRACT_ID`.
With `STELLAR_FEATURES_ENABLED=false` (default for local dev), the API can boot without contract IDs.

### Get Account Balance
`GET /stellar/balance/:address`

### Verify Transaction
`POST /stellar/verify`
```json
{
  "txHash": "a1b2c3d4e5f6..."
}
```

### Create an anchor receipt
`GET /stellar/anchor/receipts/:commitment`

Returns a versioned receipt only when the stored Merkle path matches the
commitment and the root is recorded by the configured anchor contract. The
receipt includes the network, contract ID, root, proof path, and recorded
ledger sequence, but never includes confession text or account identity.
Unrecorded, mismatched, or unfinalized roots return `verified: false` with a
stable reason; RPC outages remain retryable service errors.

### Verify an anchor receipt
`POST /stellar/anchor/receipts/verify`

Accepts a version 1 receipt returned by the endpoint above and checks its
hashes, configured network and contract, Merkle path, on-chain root, and
recorded ledger. Rejections use stable reasons such as `malformed_hash`,
`unsupported_schema_version`, `network_mismatch`, and `ledger_mismatch`.

### Check Account Existence
`GET /stellar/account-exists/:address`

### Invoke Soroban Contract (Admin Only)
`POST /stellar/invoke-contract`
```json
{
  "contractId": "CC...",
  "functionName": "anchor_confession",
  "args": ["hash", 1234567890],
  "sourceAccount": "GB..."
}
```

## Usage Example
```typescript
// Get balance
const balance = await stellarService.getAccountBalance('GB...');
// Anchor a confession
await contractService.anchorConfession('hash', Date.now(), 'SC...');
```

## Security Notes
- Never log or expose secret keys
- All secrets must be provided via environment variables
- Input validation and error handling are enforced

## Testing
Run all tests:
```bash
npm run test
npm run test:e2e
```

## Environment Variables
See `.env.example` for all required variables.

## Gotchas & Edge Cases
- Testnet and mainnet configs must be set correctly
- Contract parameter encoding must match Soroban contract ABI
- Network errors are common; always handle exceptions
- A paused contract returns HTTP 503 with the stable
  `code: "CONTRACT_PAUSED"` and a user-safe message. Treat HTTP 503 as
  retryable and retry later rather than immediately resubmitting. The backend
  does not resubmit a pause failure automatically.

## TODO
- Optimize contract parameter encoding for complex types
- Add more granular admin guards for contract endpoints
