# Test production URL preflight

Test commands run a production URL preflight by default. Production-like hosts and live endpoints inherited through the environment cause the command to fail unless a read-only smoke override is explicitly approved.

To opt in, set both `XCONFESS_TEST_ALLOW_PRODUCTION_URLS=read-only-smoke` and `XCONFESS_TEST_SMOKE_OVERRIDE_REASON` to a reviewed reason. The override is logged. Synthetic fixtures remain the default and do not require live credentials or network access.
