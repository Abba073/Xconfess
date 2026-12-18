'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { parseArgs, validateOptions, runDrill } = require('../pool-saturation-drill');

test('pool drill refuses production and unmarked remote hosts', () => {
  const options = parseArgs([]);
  assert.throws(() => validateOptions({ ...options, baseUrl: 'https://api.example.com' }), /Refusing to run/);
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(() => validateOptions({ ...options, baseUrl: 'http://127.0.0.1:5000' }), /Refusing to run/);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});

test('pool drill enforces load bounds and reports post-load recovery', async () => {
  const options = {
    ...parseArgs([]),
    baseUrl: 'http://127.0.0.1:5000',
    durationSeconds: 1,
    concurrency: 2,
    maxRequests: 3,
    timeoutMs: 1000,
  };
  assert.throws(() => validateOptions({ ...options, concurrency: 21 }), /Concurrency/);

  const originalFetch = global.fetch;
  let publicReads = 0;
  global.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith('/ready')) {
      return Response.json({ status: 'ok' });
    }
    if (url.pathname.endsWith('/database-pool')) {
      return Response.json({ status: 'healthy', pool: { utilizationPercent: 12 } });
    }
    publicReads += 1;
    return Response.json({ status: 'ok' });
  };
  try {
    const result = await runDrill(options);
    assert.equal(result.requests, 3);
    assert.equal(result.readinessRecovered, true);
    assert.equal(publicReads, 4);
  } finally {
    global.fetch = originalFetch;
  }
});
