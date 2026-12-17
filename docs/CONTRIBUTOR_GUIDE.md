# Contributor Guide

## Feature Flags

Optional server-side capabilities are controlled through a validated feature-flag lifecycle. Do not scatter ad-hoc environment checks across modules; use the shared feature-flag helpers instead.

### Lifecycle

Each flag has typed metadata and a default state:

- **Rollout**: enable a capability for a bounded audience or percentage.
- **Kill-switch**: immediately disable a capability without redeploying.
- **Retirement**: mark a flag as retired so it can no longer be enabled and is removed from active evaluation.

### Validation rules

- Unknown flag identifiers must fail validation.
- Security-sensitive controls must never be overridable by client input.
- Logs must reference bounded flag identifiers only — never raw client-supplied values or secrets.

### Testing

Add focused automated coverage for the success path, authorization/privacy boundaries, and retry or failure behavior relevant to the change. Use synthetic fixtures; tests must not require production credentials, data, or network access.

Run backend tests from the repository root:

```bash
npm run backend:test
```

## Local Webhook Delivery Test Receiver

To validate webhook signatures, retries, and redaction locally without exposing a public endpoint or real user data, use the test-only receiver under `scripts/` together with the synthetic event fixtures in `xconfess-backend/test/`.

- The receiver binds to `localhost` only in development and refuses to start when `NODE_ENV=production`.
- Incoming deliveries are checked for a valid timestamp and replay protection; stale or replayed requests are rejected.
- Fixtures are synthetic and require no production credentials, data, or network access.

Run the receiver as part of the local test workflow before exercising webhook delivery tests.
