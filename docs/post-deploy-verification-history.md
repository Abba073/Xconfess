# Post-deploy verification history

`scripts/post-deploy-verify.js` retains the full local evidence file and a
second, bounded summary record under `<evidence-dir>/history/`. Each summary is
keyed by a SHA-256 hash of environment, commit SHA, CI run ID, and artifact
digest. It contains only release identity, check names/status/timestamps, and
aggregate counts; check error text and response details are excluded. At most
the 100 most recently written summaries are retained in each evidence
directory.

Provide the deployed artifact digest to bind a verification record to the
provenance manifest:

```bash
export ARTIFACT_SHA256="$(sha256sum /path/to/deployed-artifact.tar.gz | cut -d ' ' -f1)"
npm run post-deploy:verify:staging
```

The same value can be supplied as `--artifact-digest <sha256>`. The script
normalizes it to `sha256:<lowercase-hex>`. When a digest is unavailable, the
record explicitly says `unavailable`; do not treat that record as artifact
provenance evidence. Retain the `history/` directory with the corresponding
release verification artifacts.
