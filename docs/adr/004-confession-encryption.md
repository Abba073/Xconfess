# ADR-004: Confession Encryption at Rest

## Status

Accepted

## Context

Confessions are anonymous by design. Storing confession text in plaintext in the database means a database breach would expose all content directly. Encrypting confession content at rest adds a layer of protection even if the database is compromised, as long as the encryption key is stored separately.

## Options Considered

- **Option A — Plaintext storage**: No encryption. Simple to implement and query, but a database breach exposes all confession content.
- **Option B — AES-256-GCM application-layer encryption**: Encrypt confession text in the NestJS service layer before writing to the database. Decrypt on read. Key stored in environment variable.
- **Option C — PostgreSQL pgcrypto column encryption**: Encrypt at the database level using pgcrypto. Keeps encryption logic out of application code but ties it to PostgreSQL.

## Decision

We chose **Option B** — AES-256-GCM encryption in the application layer.

AES-256-GCM provides authenticated encryption (integrity + confidentiality). Implementing it in the service layer keeps encryption logic version-controlled and testable. The encryption key is injected via environment variable and never committed to source control.

## Key-version policy

The envelope-encryption columns on `AnonymousConfession` are classified in
`docs/data-classification-registry.json`. New writes use the active key version;
readers must retain every key version still needed to decrypt existing rows.
Unknown versions fail closed rather than falling back to the active key.

The `key_version` column records the wrapping-key version. The migration
`20260725000001-backfill-default-key-version.ts` assigns `v1` to existing rows
whose version is null, preserving the version association for their encrypted
payloads. Any newly added encrypted TypeORM column must have an add-column
migration registered for that field. The classification gate checks entity
decorator metadata, registry entries, this policy, and the linked migration
source; it never reads entity values or database contents.

### External key-version policy

The encrypted `User` fields do not persist a key-version column. They are
treated as a single externally configured key version; that key must not be
rotated or retired until a version-aware dual-read and re-encryption migration
is available and complete. `baseline` entries in the registry identify fields
already present in the base schema but lacking a tracked DDL migration. They
are accepted only while the same encrypted field exists in the base revision;
new or changed encrypted fields require a real schema migration.

## Consequences

### Positive

- Database breach does not expose plaintext confession content
- Encryption logic is tested and version-controlled alongside application code
- GCM mode detects tampering via authentication tag

### Negative

- Full-text search on encrypted fields is not possible — search indexes must use separate plaintext fields or hashes
- Key rotation requires re-encrypting all existing confession rows
- Loss of the encryption key means permanent loss of all confession content

## References

- xconfess-backend/src/utils/confession-encryption.ts
- xconfess-backend/src/utils/confession-encryption.spec.ts
- xconfess-backend/src/encryption/
