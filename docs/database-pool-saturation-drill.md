# Database pool saturation recovery drill

The drill sends a bounded number of anonymous requests to the read-only
`/api/health/database-pool` diagnostics endpoint, captures readiness and
database-pool metrics before and after the load, and confirms that a public
read and readiness recover when the load ends. It never writes application
data or stores request/response bodies.

## Safety limits

- The default target is `http://127.0.0.1:5000`; only localhost or a host whose
  name explicitly contains `staging`, `sandbox`, or `preview` is accepted.
- `NODE_ENV=production` always aborts. Never point the drill at production.
- Defaults are 30 seconds, five concurrent requests, and at most 50 requests.
  Hard limits are 60 seconds, 20 concurrent requests, and 50 requests.
- Each request times out after five seconds. The drill waits for active
  requests to finish before checking recovery.
- Output contains aggregate counts, latency percentiles, and pool utilization;
  it does not persist row data or query text.

## Run

From the repository root, against a local non-production backend:

```bash
npm run pool:drill
```

For a staging host and a smaller run:

```bash
npm run pool:drill -- --base-url https://staging.example.test \
  --duration-seconds 15 --concurrency 3 --max-requests 40
```

Before starting, confirm `/api/health/ready` is healthy and alert routing is
being observed by the on-call operator. During the drill, watch the pool
utilization and existing database saturation alerts. Stop by terminating the
command; no infrastructure or database settings are changed. After it exits,
verify the JSON summary reports `passed: true`, `poolRecovered: true`, and
`readinessRecovered: true`, then confirm
`/api/health/ready` and `/api/public/traction` remain healthy. If readiness
does not recover, stop other staging load, inspect pool/lock metrics, and use
the database incident procedure before repeating the drill.

The drill does not inject a production-like database outage or guarantee that
the configured pool threshold will be crossed. Use a dedicated staging
environment with a suitably small pool, and treat any alert threshold exercise
as an explicitly coordinated staging activity.
