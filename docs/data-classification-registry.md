# Data Classification Registry

This registry classifies user-owned and sensitive record classes and links each
to its lifecycle rules in `docs/data-lifecycle-map.md`.

## Classification levels

| Level | Description |
| --- | --- |
| `public` | Safe to expose without restriction. |
| `internal` | Restricted to authenticated operators. |
| `confidential` | User-owned data; access limited to the owner and authorized workers. |
| `restricted` | Highly sensitive (auth, audit); strict access and retention controls. |

## Record classes

| Record class | Level | Owner entity | Lifecycle map |
| --- | --- | --- | --- |
| User profile | `confidential` | `User` | `docs/data-lifecycle-map.md` |
| Confession / post | `confidential` | `Confession` | `docs/data-lifecycle-map.md` |
| Comment | `confidential` | `Comment` | `docs/data-lifecycle-map.md` |
| Reaction | `internal` | `Reaction` | `docs/data-lifecycle-map.md` |
| Notification | `confidential` | `Notification` | `docs/data-lifecycle-map.md` |
| Session / auth token | `restricted` | `Session` | `docs/data-lifecycle-map.md` |
| Export artifact | `confidential` | `ExportJob` | `docs/data-lifecycle-map.md` |
| Audit log entry | `restricted` | `AuditLog` | `docs/data-lifecycle-map.md` |

Every sensitive record class must have an owner and a terminal-state rule in the
lifecycle map. Gaps are filed as issues rather than guessed.

## Validation

```bash
npm run ci:doc-audit && npm run ci:doc-links
```
