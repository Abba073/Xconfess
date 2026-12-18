#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PRIVATE_FIELD_PATTERN = /(?:private[_ -]?key|signing[_ -]?secret|mnemonic|seed)/i;

function validateEvidenceManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return ['Contract release evidence manifest must be a JSON object.'];
  }
  const serialized = JSON.stringify(manifest);
  if (/PRIVATE KEY/i.test(serialized) || Object.keys(flatten(manifest)).some((key) => PRIVATE_FIELD_PATTERN.test(key))) {
    errors.push('Private signing data is not allowed in release evidence.');
  }
  for (const network of ['testnet', 'mainnet']) {
    const evidence = manifest.networks?.[network];
    if (!evidence || typeof evidence !== 'object') {
      errors.push(`Missing ${network} evidence.`);
      continue;
    }
    for (const field of ['abi_sha256', 'wasm_sha256', 'approval', 'runbook']) {
      if (typeof evidence[field] !== 'string' || !evidence[field].trim()) errors.push(`Missing ${network} ${field}.`);
    }
    if (typeof evidence.abi_sha256 === 'string' && !/^[a-f0-9]{64}$/.test(evidence.abi_sha256)) errors.push(`Invalid ${network} abi_sha256.`);
    if (typeof evidence.wasm_sha256 === 'string' && !/^[a-f0-9]{64}$/.test(evidence.wasm_sha256)) errors.push(`Invalid ${network} wasm_sha256.`);
  }
  return errors;
}

function flatten(value, prefix = '', output = {}) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) flatten(child, prefix ? `${prefix}.${key}` : key, output);
  } else if (prefix) output[prefix] = value;
  return output;
}

function main(argv = process.argv.slice(2)) {
  const manifestPath = argv.includes('--manifest')
    ? argv[argv.indexOf('--manifest') + 1]
    : 'deployments/contract-release-evidence.json';
  const absolutePath = path.resolve(process.cwd(), manifestPath);
  const manifest = JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
  const errors = validateEvidenceManifest(manifest);
  for (const [networkName, evidence] of Object.entries(manifest.networks || {})) {
    for (const [field, file] of [['abi_sha256', 'deployments/contract-abi-manifest.json'], ['wasm_sha256', 'deployments/contract-wasm-manifest.json']]) {
      if (typeof evidence[field] !== 'string') continue;
      const actual = crypto.createHash('sha256').update(fs.readFileSync(path.resolve(process.cwd(), file))).digest('hex');
      if (evidence[field] !== actual) errors.push(`${networkName} ${field} does not match ${file}.`);
    }
  }
  if (errors.length) {
    for (const error of errors) console.error(`FAIL: ${error}`);
    return 1;
  }
  console.log('Contract release evidence manifest valid.');
  return 0;
}

if (require.main === module) {
  try { process.exitCode = main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { flatten, validateEvidenceManifest };
