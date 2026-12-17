# Backend API and write contracts

## API versions

The backend uses URI versioning. Existing controllers are exposed at both
`/api/v1` and their existing `/api` paths, so the versioned API can be adopted
without breaking current clients. New controllers must declare a version and
are exposed below `/api/v{version}`. `GET /api/v1/version` reports the
supported versions and selection policy.

Unversioned `/api` routes emit Deprecation, Sunset, and successor Link headers
pointing to the matching `/api/v1` path. The current legacy sunset is
2027-12-17. For later route-specific replacements, mark the handler with
`@ApiDeprecated`; its metadata overrides the compatibility default and enables
usage telemetry for the migration decision.

## Validation and error responses

The global validation pipe transforms DTOs, whitelists declared properties,
rejects unknown properties, and returns `VALIDATION_FAILED` with
`details.fields`, keyed by dotted DTO path. HTTP errors use the shared
`code`, `message`, `details`, `requestId`, `timestamp`, and `path` envelope.
Domain and authorization errors should use `AppException` or standard Nest
HTTP exceptions; stack traces are not part of client responses.

## Idempotent writes

Mutating endpoints that accept `Idempotency-Key` must bind the key to a
canonical payload hash, replay the original completed response, reject a
different payload, serialize concurrent requests, and document key retention.
Confession creation uses the persisted 24-hour record and removes expired
records both on key reuse and via daily cleanup. Tips, reports, and notification
outbox dispatch retain their existing module-specific idempotency contracts.
External effects must be dispatched through an outbox or a provider-supported
idempotency key rather than performed inside a database transaction.

## Transaction boundaries

Use `RequestTransactionService.executeInTransaction` for database writes that
must commit or roll back together. It reuses an active transaction context and
otherwise owns a query runner. Report creation persists the report and its
notification outbox event in one transaction. Notification delivery runs
after commit through the outbox dispatcher. Stellar/network calls and email
delivery are not transaction participants; use outbox/reconciliation or
compensation for those effects.
