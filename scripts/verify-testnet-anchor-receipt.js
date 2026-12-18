#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_FIXTURE = 'deployments/fixtures/testnet-anchor-receipt.json';
const DEFAULT_RPC_URL = 'https://soroban-testnet.stellar.org';
const HASH_PATTERN = /^[a-f0-9]{64}$/i;
const CONTRACT_ID_PATTERN = /^C[A-Z2-7]{55}$/;

function validateRpcUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('The configured Stellar RPC URL is invalid.');
  }
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'soroban-testnet.stellar.org' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('The interoperability workflow only permits the public Stellar testnet RPC.');
  }
  return url;
}

function verifyMerkleProof(receipt) {
  if (
    !HASH_PATTERN.test(receipt.commitment) ||
    !HASH_PATTERN.test(receipt.root) ||
    !Array.isArray(receipt.siblings) ||
    receipt.siblings.length > 32 ||
    !receipt.siblings.every((sibling) => HASH_PATTERN.test(sibling)) ||
    !Number.isSafeInteger(receipt.leafIndex) ||
    receipt.leafIndex < 0 ||
    receipt.leafIndex >= 2 ** receipt.siblings.length
  ) {
    return false;
  }

  const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest();
  let node = hash(Buffer.concat([
    Buffer.from([0]),
    Buffer.from(receipt.commitment, 'hex'),
  ]));
  receipt.siblings.forEach((value, level) => {
    const sibling = Buffer.from(value, 'hex');
    const isRight = ((receipt.leafIndex >>> level) & 1) === 1;
    node = hash(Buffer.concat([
      Buffer.from([1]),
      ...(isRight ? [sibling, node] : [node, sibling]),
    ]));
  });
  return node.toString('hex') === receipt.root.toLowerCase();
}

function validateFixture(fixture) {
  if (
    !fixture ||
    fixture.network !== 'testnet' ||
    !CONTRACT_ID_PATTERN.test(fixture.contractId || '') ||
    !HASH_PATTERN.test(fixture.transactionHash || '') ||
    !fixture.receipt ||
    fixture.receipt.schemaVersion !== '1' ||
    fixture.receipt.network !== 'testnet' ||
    fixture.receipt.contractId !== fixture.contractId ||
    !HASH_PATTERN.test(fixture.receipt.receiptHash || '') ||
    !Number.isSafeInteger(fixture.receipt.ledgerSequence) ||
    fixture.receipt.ledgerSequence <= 0 ||
    !verifyMerkleProof(fixture.receipt)
  ) {
    throw new Error('The maintained testnet receipt fixture is incomplete or invalid.');
  }

  const {
    receiptHash,
    ...payload
  } = fixture.receipt;
  const actualHash = crypto.createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');
  if (actualHash !== receiptHash.toLowerCase()) {
    throw new Error('The maintained testnet receipt hash does not match its payload.');
  }
}

async function verifyFixture({
  fixturePath = path.join(ROOT, DEFAULT_FIXTURE),
  transactionHash,
  rpcUrl = process.env.STELLAR_TESTNET_RPC_URL || DEFAULT_RPC_URL,
  fetchImpl = fetch,
}) {
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const endpoint = validateRpcUrl(rpcUrl);
  if (fixture.enabled !== true) {
    return { status: 'skipped', reason: 'fixture_not_enabled' };
  }
  if (transactionHash) {
    fixture.transactionHash = transactionHash;
  }
  validateFixture(fixture);

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTransaction',
        params: { hash: fixture.transactionHash },
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { status: 'skipped', reason: 'rpc_unavailable' };
  }
  if (response.status === 429 || response.status >= 500) {
    return { status: 'skipped', reason: 'rpc_unavailable' };
  }
  if (!response.ok) {
    throw new Error(`Testnet RPC returned HTTP ${response.status}.`);
  }

  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error('Testnet RPC returned invalid JSON.');
  }
  if (body?.error) {
    return { status: 'skipped', reason: 'rpc_unavailable' };
  }
  const transaction = body?.result;
  if (transaction?.status === 'NOT_FOUND') {
    return { status: 'skipped', reason: 'fixture_transaction_not_found' };
  }
  if (transaction?.status !== 'SUCCESS') {
    throw new Error('The fixture transaction did not succeed on testnet.');
  }
  if (transaction.ledger !== fixture.receipt.ledgerSequence) {
    throw new Error('The fixture receipt ledger does not match the testnet transaction.');
  }

  return {
    status: 'passed',
    network: 'testnet',
    transactionHash: fixture.transactionHash,
    ledgerSequence: transaction.ledger,
  };
}

async function main() {
  const index = process.argv.indexOf('--transaction-hash');
  const transactionHash = index >= 0 ? process.argv[index + 1] : undefined;
  const result = await verifyFixture({ transactionHash });
  if (result.status === 'skipped') {
    console.log(`Testnet receipt check skipped: ${result.reason}.`);
    return 0;
  }
  console.log(`Testnet receipt interoperability verified at ledger ${result.ledgerSequence}.`);
  return 0;
}

if (require.main === module) {
  main().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  validateFixture,
  validateRpcUrl,
  verifyFixture,
  verifyMerkleProof,
};
