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
| `unrelated` | A different authenticated account that does not own the resource. |
| `anonymous` | A request with no valid access token. |
| `admin` | An authenticated account with the administrator role. |

### Contract

- `owner` — may read and mutate their own resources.
- `unrelated` — must never receive another account's resource; the API responds
  with `403 Forbidden` (or `404 Not Found` where existence must not be leaked).
- `anonymous` — must never receive owned resources; the API responds with
  `401 Unauthorized`.
- `admin` — may access resources only where the service explicitly declares
  administrator support; otherwise the same `403`/`404` rules apply.

If a service does not declare a principal as supported, requests from that
principal fail closed. Integrations should treat any `401`/`403`/`404` on an
owned resource as an authorization boundary, not a transient error, and must
not retry with a different principal's credentials.

## Cursor pagination contract

List endpoints that support cursor pagination return a `nextCursor` token and
accept it back via the `cursor` query parameter. Cursors are opaque, signed
tokens bound to the ordering key and the requesting principal; clients must
treat them as opaque strings and never construct or modify them.

### Consistency semantics

- Ordering is stable and deterministic (typically `createdAt DESC, id DESC`).
- Records inserted **after** a page request are not retroactively included in
  earlier pages; they appear on subsequent pages according to the ordering key.
- Records deleted between page requests are skipped without shifting the
  cursor position, so clients never see duplicates or skipped stable records.
- A cursor that has been tampered with, is malformed, or is bound to a
  different principal is rejected with `400 Bad Request`.
- When no further records exist, the response returns an empty `items` array
  and `nextCursor: null` (the terminal page).

### Example

`GET /api/confessions?limit=20&cursor=<nextCursor>`

```json
{
  "items": [ { "id": 42, "createdAt": "2026-04-25T10:00:00.000Z" } ],
  "nextCursor": "eyJpZCI6NDIsImNyZWF0ZWRBdCI6IjIwMjYtMDQtMjVUMTA6MDA6MDAuMDAwWiJ9.sig"
}
```

Terminal page:

```json
{
  "items": [],
  "nextCursor": null
}
```

## Login anomaly detection and step-up challenges

Login attempts are scored for risk. High-risk attempts require a second factor
(step-up challenge) or are blocked, depending on the configured policy. Every
anomaly and step-up event is correlated by a `requestId` so operators can trace
a single attempt end to end.

### Anomaly signals

| Signal              | Description |
|---------------------|-------------|
| `credential_stuffing` | Many distinct accounts attempted from the same source in a short window. |
| `impossible_travel`   | Two successful logins from geographically distant locations within an implausible time window. |
| `velocity`            | Login attempt rate for an account or source exceeds the configured threshold. |
| `device_novelty`      | Login from a device fingerprint not previously seen for the account. |
| `ip_novelty`          | Login from an IP address/ASN not previously seen for the account. |

### Risk scoring

Each signal contributes a weighted score; the sum is clamped to `0–100`.

| Signal              | Weight |
|-------