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
