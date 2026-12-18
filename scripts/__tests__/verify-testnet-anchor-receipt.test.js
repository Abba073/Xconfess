'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  validateFixture,
  validateRpcUrl,
  verifyFixture,
} = require('../verify-testnet-anchor-receipt');

function makeFixture() {
  const commitment = '11'.repeat(32);
  const sibling = '22'.repeat(32);
  const hash = (bytes) => crypto.createHash('sha256').update(bytes).digest();
  const leaf = hash(Buffer.concat([Buffer.from([0]), Buffer.from(commitment, 'hex')]));
  const siblingLeaf = hash(Buffer.concat([Buffer.from([0]), Buffer.from(sibling, 'hex')]));
  const root = hash(Buffer.concat([Buffer.from([1]), leaf, siblingLeaf])).toString('hex');
  const payload = {
    schemaVersion: '1',
    network: 'testnet',
    contractId: 'CB5XMDHT66EISB4WXM4YGNDHYRMZDX42TOHZEAENIUTSSMRFHJSFRNHB',
    commitment,
    root,
    leafIndex: 0,
    siblings: [sibling],
    ledgerSequence: 81,
  };
  return {
    enabled: true,
    network: 'testnet',
    contractId: payload.contractId,
    transactionHash: 'ab'.repeat(32),
    receipt: {
      ...payload,
      receiptHash: crypto.createHash('sha256')
        .update(JSON.stringify(payload))
        .digest('hex'),
    },
  };
}

test('rejects mainnet and non-public RPC endpoints', () => {
  assert.throws(
    () => validateRpcUrl('https://soroban-rpc.stellar.org'),
    /only permits the public Stellar testnet RPC/,
  );
  assert.throws(
    () => validateRpcUrl('http://soroban-testnet.stellar.org'),
    /only permits the public Stellar testnet RPC/,
  );
});

test('validates receipt hashes, network, and inclusion proof before RPC access', () => {
  const fixture = makeFixture();
  assert.doesNotThrow(() => validateFixture(fixture));
  assert.throws(
    () => validateFixture({
      ...fixture,
      receipt: { ...fixture.receipt, network: 'mainnet' },
    }),
    /fixture is incomplete or invalid/,
  );
  assert.throws(
    () => validateFixture({
      ...fixture,
      receipt: { ...fixture.receipt, commitment: 'malformed' },
    }),
    /fixture is incomplete or invalid/,
  );
});

test('skips safely when the public RPC is unavailable', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'testnet-receipt-'));
  const fixturePath = path.join(directory, 'fixture.json');
  fs.writeFileSync(fixturePath, JSON.stringify(makeFixture()));
  try {
    await assert.doesNotReject(async () => {
      assert.deepEqual(
        await verifyFixture({
          fixturePath,
          rpcUrl: 'https://soroban-testnet.stellar.org',
          fetchImpl: async () => {
            throw new Error('network unavailable');
          },
        }),
        { status: 'skipped', reason: 'rpc_unavailable' },
      );
    });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('accepts a successful fixture transaction when its receipt ledger matches', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'testnet-receipt-'));
  const fixturePath = path.join(directory, 'fixture.json');
  fs.writeFileSync(fixturePath, JSON.stringify(makeFixture()));
  const fetchImpl = async (_url, request) => {
    const body = JSON.parse(request.body);
    assert.equal(body.method, 'getTransaction');
    assert.equal(body.params.hash, 'ab'.repeat(32));
    return new Response(JSON.stringify({
      result: { status: 'SUCCESS', ledger: 81 },
    }), { status: 200 });
  };
  try {
    assert.deepEqual(
      await verifyFixture({
        fixturePath,
        rpcUrl: 'https://soroban-testnet.stellar.org',
        fetchImpl,
      }),
      {
        status: 'passed',
        network: 'testnet',
        transactionHash: 'ab'.repeat(32),
        ledgerSequence: 81,
      },
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
