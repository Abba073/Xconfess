# API Integration Guide

This guide helps third-party developers integrate with the xConfess HTTP API.
It covers authentication, public endpoints, rate limits, error handling, webhook delivery, and copy-paste examples in `curl`, JavaScript, and Python.

## Base URL

All endpoints are served under the server base URL plus the global API prefix:

- `https://<your-host>/api`

For local development, the backend runs at `http://localhost:5000/api` by default.

## Authentication Overview

xConfess uses stateless JWT authentication for protected routes.
Third-party integrations should authenticate by exchanging email/password credentials for an access token.

### Supported auth endpoints

- `POST /api/users/register` — create a new account
- `POST /api/users/login` — login with email/password
- `POST /api/auth/login` — alternative login endpoint (same payload)
- `GET /api/auth/me` — get profile for current JWT user
- `GET /api/auth/session` — get authenticated session information
- `POST /api/auth/logout` — acknowledge logout
- `POST /api/auth/forgot-password` — request password reset
- `POST /api/auth/reset-password` — complete password reset

### Login request

`POST /api/auth/login`

Request body:

```json
{
  "email": "alice@example.com",
  "password": "Str0ng!Pass#1"
}
```

Successful response:

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "anonymousUserId": "anon_7f3a2b1c",
  "user": {
    "id": 1,
    "username": "alice_42",
    "role": "user",
    "is_active": true
  }
}
```

> Tip: `POST /api/users/login` is equivalent for login flows and can be used interchangeably.

### Use the JWT

Include the token on protected requests:

```http
Authorization: Bearer <access_token>
```

### Profile endpoints

- `GET /api/auth/me`
- `GET /api/auth/session`
- `GET /api/users/profile`

These return the current authenticated user profile. Use whichever route best fits your integration.

## Local webhook delivery test receiver

Contributors can validate webhook signatures, retry behavior, and payload
redaction locally without exposing a public endpoint or using real user data.

### Running the receiver

```bash
npm run webhook:receiver
```

The receiver is a **test-only** tool:

- It binds only to `127.0.0.1` (localhost) and is never reachable from other
  hosts.
- It refuses to start when `NODE_ENV=production` (or when production mode is
  otherwise detected), exiting with a non-zero status.
- It uses synthetic event fixtures only; no production credentials, data, or
  network access are required.

### Signature and replay validation

Incoming deliveries are validated before being accepted:

- The `X-Webhook-Timestamp` header must be present and within the allowed
  clock-skew window; stale or future timestamps are rejected.
- The `X-Webhook-Signature` header must match the HMAC computed over the
  timestamp and raw request body using the local test secret.
- Each delivery carries a unique `X-Webhook-Id`; replayed IDs are rejected to
  prevent duplicate processing.

Rejected deliveries return `401 Unauthorized` (invalid signature or timestamp)
or `409 Conflict` (replayed delivery) and are logged with secrets redacted.

### Synthetic fixtures

Synthetic event fixtures live alongside the receiver under `scripts/` and are
loaded by the local test workflow. They contain only fake identifiers and
placeholder values and must never be replaced with production data.

## Service-to-service authentication (internal jobs)

Internal job callbacks and administrative automation authenticate with a
narrowly scoped **service credential** that is distinct from browser cookies
and user JWTs. Service credentials are only accepted on internal job and
administrative automation routes; they are rejected on all public user routes.

### Credential contract

- A service credential is presented via the `X-Service-Credential` header (or
  `Authorization: Service <credential>`). It is never accepted from cookies.
- Each credential carries an explicit set of **scopes** (for example
  `jobs:callback`, `admin:automation`). The server verifies the required scope
  for each operation; a credential lacking the operation's scope is rejected
  with `403 Forbidden`.
- Credentials are **rotatable**: a credential has a stable identifier plus a
  secret, and rotation issues a new secret while the previous secret remains
  valid only for a bounded overlap window. Clients should rotate proactively
  and never reuse a retired secret.
- Credentials include **replay protection**: each request must carry a unique
  `X-Service-Nonce` and a `X-Service-Timestamp` within the allowed clock-skew
  window. Replayed or stale requests are rejected with `401 Unauthorized`.
- Credential values are never echoed in responses and are redacted from logs
  under every failure path (invalid, expired, wrong scope, or replayed).

### Example request

```http
POST /api/internal/jobs/callback
X-Service-Credential: <service-credential>
X-Service-Nonce: 8f2c1a9e-4b7d-4c1e-9a2f-1d3e5b7c9a01
X-Service-Timestamp: 2026-04-25T10:00:00.000Z
Content-Type: application/json
```

### Integration guidance

- Never send a service credential to public user routes; the server rejects it
  there and the rejection is logged with the credential redacted.
- Treat `401`/`403` on a service route as an authentication/authorization
  boundary, not a transient error, and do not retry with a different
  credential's scopes.
- Generate a fresh nonce per request; retrying a failed request requires a new
  nonce and timestamp.

## Feature-flag lifecycle

Optional server-side capabilities are gated by a validated feature-flag registry
rather than ad-hoc environment checks. Each flag has typed metadata, a default
state, and explicit rollout, kill-switch, and retirement semantics.

### Contract

- Flags are identified by bounded, stable identifiers (for example
  `confession_anchoring`). Unknown flag identifiers fail validation and are
  rejected rather than silently treated as disabled.
- Security-sensitive flags (for example authentication or authorization
  controls) are server-controlled only. Client-supplied headers, query
  parameters, or request bodies can never override them.
- Evaluation helpers resolve a flag's effective state from its metadata and
  default behavior, honoring kill-switch and retirement states before rollout
  percentages.
- Logs reference flags by bounded identifier only; they never include raw
  client input or unbounded values.

### Integration guidance

Clients should not attempt to toggle or infer server-side flags. Treat a
disabled or retired capability as unavailable and surface a neutral message;
do not retry with client-supplied overrides.

## Contract capability compatibility

Optional Stellar features depend on capabilities that may not be present in the
deployed contract. Clients can query a safe, read-only compatibility endpoint
before attempting any feature-specific transaction.

`GET /api/stellar/capabilities`

Response:

```json
{
  "network": "testnet",
  "contractId": "C...",
  "capabilities": {
    "confessionAnchoring": { "supported": true },
    "tipSplitting": { "supported": false, "reason": "Contract does not expose tip splitting" }
  }
}
```

### Contract

- The endpoint is read-only and never submits a transaction.
- Each capability reports `supported: true|false`; unsupported capabilities
  include a safe, nontechnical `reason` suitable for display to end users.
- `network` identifies the network the backend is configured for. Clients must
  compare it against their own expected network and surface a distinct
  "network mismatch" state rather than treating it as an unsupported capability.
- When a capability is unsupported, clients must disable the corresponding
  action and explain why; they must never attempt the transaction.
- Feature-independent flows (browsing, authentication, profile management)
  remain fully usable regardless of capability support.

## Error-code mapping

Contract, backend, and frontend errors are mapped through a single checked-in
error registry so that a contract error never surfaces as an unsafe or
misleading message to users.

### Contract

- Every public error code in the registry has a mapped, safe user-facing
  message.
- Unknown or unmapped error codes fall back to a neutral message (for example,
  "Something went wrong. Please try again.") rather than echoing raw details.
- Raw panic messages, XDR blobs, stack traces, and other internal diagnostics
  are never rendered to end users; they are logged server-side only.
- Backend normalization maps contract error codes to stable API error codes
  before responses are returned to clients.

### Integration guidance

Clients should branch on the stable API error code, not on message text, and
should treat unknown codes as the neutral fallback. Do not display raw error
payloads from the contract layer to users.

## Account ownership boundaries

Resources owned by an account (confessions, messages, notifications, exports,
and account deletion jobs) are only returned to principals that are explicitly
authorized for them. Every service that exposes owned resources declares the
principals it supports, and requests from any other principal are rejected
rather than silently returning data.

### Supported principals

| Principal | Description |
|-----------|-------------|
| `owner` | The authenticated account that owns the resource. |
| `unrelated` | A different authenticated account

/* … truncated 2117 chars — edit only what you need near the top … */