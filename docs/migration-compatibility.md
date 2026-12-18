# Migration compatibility metadata

`deployments/migration-compatibility.json` declares the application versions compatible with both the expand and contract phases of every checked-in database migration. The release compatibility check blocks migrations whose declaration or required phases are missing.

For expand/contract migrations, set `expand.application_versions` and `contract.application_versions` to the reviewed compatible ranges. Keep the JSON and migration together in the same change.
