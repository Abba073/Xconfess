# Architecture and Route Security Governance

## Backend module dependencies

Backend feature modules live under `xconfess-backend/src/<module>/`. Imports
within a module are private implementation details; cross-module imports are
explicit dependency directions and must be reviewed. The current directions
are recorded in `scripts/.api-snapshot.json` as `moduleDependencyAllowlist`.
The governance check rejects any new cross-module direction that is not listed.

Run the check with:

```bash
node scripts/repo-security-governance.js
```

When a dependency direction is needed, prefer an owning module's public
service/API over importing its entities or implementation files. Review the
cycle and ownership impact, then update the baseline only as part of the same
reviewed change:

```bash
node scripts/repo-security-governance.js --update-baseline
```

The allowlist is a compatibility baseline for existing dependencies, not a
blanket permission to add dependencies. New directions require an explanation
in the change and a review by the owners of both modules.

## Externally reachable route inventory

The same check inventories Nest controller methods and Next.js `app/api`
handlers. For each endpoint it records the HTTP method, resolved route path,
source handler, Nest guard annotations, global rate-limit guard, explicit
`@Throttle` settings, and statically identifiable Next.js auth/rate-limit
helpers. It contains no environment values or request/response data.

The checked-in source fingerprint in `scripts/.api-snapshot.json` is the
reviewed baseline for the generated inventory. A new endpoint, removed
endpoint, or change in its recorded auth/rate-limit metadata fails CI until
the classification is reviewed and the fingerprint is updated. Print the
current inventory for review with:

```bash
node scripts/repo-security-governance.js --json
```

The check is deliberately source-metadata based: it catches unreviewed route
and annotation changes, but does not replace authorization tests or review of
the behavior inside a handler or its called services.
