#!/usr/bin/env node
'use strict';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const PRODUCTION_MARKERS = ['prod', 'production', 'mainnet', 'render.com', 'vercel.app'];

function hostnameFrom(value) {
  try {
    const parsed = new URL(value.includes('://') ? value : `https://${value}`);
    return parsed.hostname.toLowerLowerCase();
  } catch {
    return String(value).trim().toLowerCase();
  }
}

function isProductionTarget(value) {
  const hostname = hostnameFrom(value);
  if (!hostname || LOCAL_HOSTS.has(hostname)) return false;
  return PRODUCTION_MARKERS.some((marker) => hostname.includes(marker));
}

function scanEnvironment(env = process.env) {
  const findings = [];
  for (const [key, value] of Object.entries(env)) {
    if (!value || typeof value !== 'string' || !/(https?:\/\/|[a-z0-9.-]+\.[a-z]{2,})/i.test(value)) continue;
    for (const candidate of value.split(/[\s,;]+/).filter(Boolean)) {
      if (isProductionTarget(candidate)) findings.push({ key, value: candidate, hostname: hostnameFrom(candidate) });
    }
  }
  return findings;
}

function preflight(env = process.env) {
  const findings = scanEnvironment(env);
  if (!findings.length) {
    console.log('Test production URL preflight: no production targets detected.');
    return { ok: true, findings, override: false };
  }
  if (env.XCONFESS_TEST_ALLOW_PRODUCTION_URLS === 'read-only-smoke') {
    if (!env.XCONFESS_TEST_SMOKE_OVERRIDE_REASON?.trim()) {
      throw new Error('XCONFESS_TEST_SMOKE_OVERRIDE_REASON is required for read-only production smoke overrides.');
    }
    console.warn(`[test-preflight] Explicit read-only smoke override: ${env.XCONFESS_TEST_SMOKE_OVERRIDE_REASON}`);
    for (const finding of findings) console.warn(`[test-preflight] Allowed production target ${finding.key}=${finding.hostname}`);
    return { ok: true, findings, override: true };
  }
  throw new Error(`Production targets detected in test environment: ${findings.map((item) => `${item.key}=${item.hostname}`).join(', ')}. Set XCONFESS_TEST_ALLOW_PRODUCTION_URLS=read-only-smoke and provide XCONFESS_TEST_SMOKE_OVERRIDE_REASON for an explicit read-only smoke override.`);
}

if (require.main === module) {
  try {
    preflight();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { hostnameFrom, isProductionTarget, preflight, scanEnvironment };
