# Service-to-Service Authentication for Internal Jobs

Internal job callbacks and administrative automation must authenticate with a
narrowly scoped **service credential** that is distinct from browser cookies
and user JWTs. Service credentials are never accepted on public user routes.

## Credential contract

A service credential is presented via the `X-Service-Credential` header (or the
`Authorization: Service <token>` scheme) and carries:

- `serviceId` — stable identifier for the calling internal job/automation.
- `scopes` — explicit list of operations the credential may perform
  (e.g. `jobs:callback`, `admin:automation`). Scopes are verified per operation;
  a credential lacking the required scope is rejected with `403`.
- `keyId` — identifier of the active signing key, enabling rotation.
- `issuedAt` / `expiresAt` — short-lived validity window.
- `nonce` — unique per request, used for replay protection.

## Rotation

Keys are referenced by `keyId`. During rotation, both the previous and the new
key are accepted until the previous key's `expiresAt` passes; after that the
previous `keyId` is rejected. Rotating a credential does not require downtime.

## Replay protection

Each credential includes a `nonce` and a short `expiresAt`. The verifier records
seen nonces for the credential's validity window and rejects any repeated
nonce with `401`. Requests outside the validity window are rejected.

## Failure handling and logging

Every failure path (missing header, malformed credential, unknown `keyId`,
expired credential, replayed nonce, insufficient scope) returns a generic error
and **redacts the credential value** from logs. The raw credential must never be
written to application logs, error messages, or audit records.

## Public route boundary

Service credentials are only honored by internal job and administrative
endpoints. Public user routes ignore and reject service credentials, so a
service credential can never be used to impersonate a user or bypass user
session/JWT checks.

## Testing

Automated coverage uses synthetic fixtures only (no production credentials,
data, or network access) and covers:

- success path for an authorized internal job callback,
- authorization/privacy boundaries (wrong scope, public route rejection),
- retry/failure behavior (expired credential, replayed nonce, rotation window),
- log redaction of the credential on every failure path.
