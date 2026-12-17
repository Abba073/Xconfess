#!/usr/bin/env node
'use strict';

const DEFAULT_BASE_URL = process.env.BACKEND_URL || 'http://127.0.0.1:5000';
const MAX_DURATION_SECONDS = 60;
const MAX_CONCURRENCY = 20;
const MAX_REQUESTS = 50;

function parseArgs(argv = process.argv.slice(2)) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    durationSeconds: 30,
    concurrency: 5,
    maxRequests: 50,
    timeoutMs: 5000,
  };
  for (let index = 0; index < argv.length; index += 1) {
    switch (argv[index]) {
      case '--base-url': options.baseUrl = argv[++index]; break;
      case '--duration-seconds': options.durationSeconds = Number(argv[++index]); break;
      case '--concurrency': options.concurrency = Number(argv[++index]); break;
      case '--max-requests': options.maxRequests = Number(argv[++index]); break;
      case '--timeout-ms': options.timeoutMs = Number(argv[++index]); break;
      default: throw new Error(`Unknown option: ${argv[index]}`);
    }
  }
  return options;
}

function validateOptions(options) {
  const url = new URL(options.baseUrl);
  const host = url.hostname.toLowerCase();
  const local = ['localhost', '127.0.0.1', '::1'].includes(host);
  const nonProductionName = /(^|[.-])(staging|sandbox|preview)([.-]|$)/.test(host);
  if (url.username || url.password) {
    throw new Error('Credentials are not allowed in the base URL');
  }
  if (
    process.env.NODE_ENV === 'production' ||
    (!local && !nonProductionName)
  ) {
    throw new Error(
      'Refusing to run: choose localhost or an explicitly named staging, sandbox, or preview host',
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Base URL must use HTTP or HTTPS');
  }
  if (
    !Number.isInteger(options.durationSeconds) ||
    options.durationSeconds < 1 ||
    options.durationSeconds > MAX_DURATION_SECONDS
  ) {
    throw new Error(`Duration must be between 1 and ${MAX_DURATION_SECONDS} seconds`);
  }
  if (
    !Number.isInteger(options.concurrency) ||
    options.concurrency < 1 ||
    options.concurrency > MAX_CONCURRENCY
  ) {
    throw new Error(`Concurrency must be between 1 and ${MAX_CONCURRENCY}`);
  }
  if (
    !Number.isInteger(options.maxRequests) ||
    options.maxRequests < 1 ||
    options.maxRequests > MAX_REQUESTS
  ) {
    throw new Error(`Maximum requests must be between 1 and ${MAX_REQUESTS}`);
  }
  if (
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 250 ||
    options.timeoutMs > 15000
  ) {
    throw new Error('Request timeout must be between 250 and 15000 milliseconds');
  }
  return url.origin;
}

async function getJson(url, timeoutMs) {
  const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`${new URL(url).pathname} returned ${response.status}`);
  return response.json();
}

function percentile(values, fraction) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

async function runDrill(options) {
  const baseUrl = validateOptions(options);
  const healthUrl = `${baseUrl}/api/health`;
  const readyUrl = `${healthUrl}/ready`;
  const poolUrl = `${healthUrl}/database-pool`;
  const feedUrl = `${baseUrl}/api/public/traction`;
  const before = await getJson(readyUrl, options.timeoutMs);
  const poolBefore = await getJson(poolUrl, options.timeoutMs);
  if (before.status !== 'ok' && before.status !== 'up') {
    throw new Error('Readiness was not healthy before the drill; aborting');
  }
  if (!poolBefore || typeof poolBefore.status !== 'string' || poolBefore.status === 'outage') {
    throw new Error('Database pool metrics are unavailable before the drill; aborting');
  }

  const deadline = Date.now() + options.durationSeconds * 1000;
  const latencies = [];
  const statusCounts = {};
  let issued = 0;
  let failed = 0;
  async function worker() {
    while (Date.now() < deadline && issued < options.maxRequests) {
      issued += 1;
      const started = Date.now();
      try {
        const response = await fetch(poolUrl, {
          signal: AbortSignal.timeout(options.timeoutMs),
        });
        latencies.push(Date.now() - started);
        statusCounts[response.status] = (statusCounts[response.status] || 0) + 1;
        await response.body?.cancel();
        if (!response.ok) failed += 1;
      } catch {
        latencies.push(Date.now() - started);
        failed += 1;
        statusCounts.error = (statusCounts.error || 0) + 1;
      }
    }
  }
  await Promise.all(Array.from({ length: options.concurrency }, () => worker()));

  const [after, poolAfter] = await Promise.all([
    getJson(readyUrl, options.timeoutMs),
    getJson(poolUrl, options.timeoutMs),
  ]);
  if (after.status !== 'ok' && after.status !== 'up') {
    throw new Error('Readiness did not recover after the load stopped');
  }
  if (!poolAfter || typeof poolAfter.status !== 'string') {
    throw new Error('Database pool metrics are unavailable after the load stopped');
  }
  const recovery = await getJson(feedUrl, options.timeoutMs);
  if (!recovery || typeof recovery !== 'object') {
    throw new Error('Public synthetic read did not recover after the load stopped');
  }
  const poolRecovered = poolAfter.status === 'healthy';
  const passed = failed === 0 && poolRecovered;

  return {
    requests: issued,
    failed,
    passed,
    statusCounts,
    latencyMs: {
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
    },
    pool: {
      before: {
        status: poolBefore.status,
        utilizationPercent: poolBefore.pool?.utilizationPercent ?? null,
      },
      after: {
        status: poolAfter.status,
        utilizationPercent: poolAfter.pool?.utilizationPercent ?? null,
      },
    },
    readinessRecovered: true,
    poolRecovered,
    completedAt: new Date().toISOString(),
  };
}

if (require.main === module) {
  try {
    const result = runDrill(parseArgs());
    result.then((summary) => {
      console.log(JSON.stringify(summary, null, 2));
      if (!summary.requests || !summary.passed) process.exitCode = 1;
    }).catch((error) => {
      console.error(`Pool saturation drill failed: ${error.message}`);
      process.exitCode = 1;
    });
  } catch (error) {
    console.error(`Pool saturation drill refused: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = { parseArgs, validateOptions, runDrill };
