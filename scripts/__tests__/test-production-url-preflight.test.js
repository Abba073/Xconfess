'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isProductionTarget, scanEnvironment, preflight } = require('../test-production-url-preflight');

test('allows local fixtures and rejects production hosts', () => {
  assert.equal(isProductionTarget('http://localhost:3000'), false);
  assert.equal(isProductionTarget('https://api.production.example.com'), true);
  assert.equal(isProductionTarget('https://app.onrender.com'), true);
});

test('explicit read-only override is logged and requires a reason', () => {
  assert.throws(() => preflight({ XCONFESS_TEST_ALLOW_PRODUCTION_URLS: 'read-only-smoke', API_URL: 'https://api.production.example.com' }), /REASON/);
  const result = preflight({
    XCONFESS_TEST_ALLOW_PRODUCTION_URLS: 'read-only-smoke',
    XCONFESS_TEST_SMOKE_OVERRIDE_REASON: 'reviewed smoke',
    API_URL: 'https://api.production.example.com',
  });
  assert.equal(result.override, true);
});

test('environment scan finds inherited production endpoints', () => {
  assert.deepEqual(scanEnvironment({ API_URL: 'https://api.production.example.com' }).map((item) => item.key), ['API_URL']);
});
