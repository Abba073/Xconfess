import { createHash } from 'crypto';
import { AnchorProofService } from './anchor-proof.service';
import { StellarConfigService } from './stellar-config.service';
import { ContractService } from './contract.service';
import { StellarAnchorProof } from './entities/stellar-anchor-proof.entity';

const sha256 = (value: Buffer) =>
  createHash('sha256').update(value).digest('hex');

describe('AnchorProofService', () => {
  const commitment = '11'.repeat(32);
  const sibling = '22'.repeat(32);
  const leaf = Buffer.from(
    sha256(Buffer.concat([Buffer.from([0]), Buffer.from(commitment, 'hex')])),
    'hex',
  );
  const siblingLeaf = Buffer.from(
    sha256(Buffer.concat([Buffer.from([0]), Buffer.from(sibling, 'hex')])),
    'hex',
  );
  const root = sha256(
    Buffer.concat([Buffer.from([1]), leaf, siblingLeaf]),
  );
  let contractService: { verifyAnchorRoot: jest.Mock };
  let repository: { upsert: jest.Mock; find: jest.Mock };
  let service: AnchorProofService;

  beforeEach(() => {
    contractService = {
      verifyAnchorRoot: jest.fn().mockResolvedValue(81),
    };
    repository = {
      upsert: jest.fn().mockResolvedValue(undefined),
      find: jest.fn().mockResolvedValue([] as StellarAnchorProof[]),
    };
    service = new AnchorProofService(
      {
        getConfig: () => ({ network: 'testnet' }),
        getContractId: () => 'C_ANCHOR',
      } as unknown as StellarConfigService,
      contractService as unknown as ContractService,
      repository as unknown as any,
    );
  });

  it('stores a valid proof only after its root is found on the configured chain', async () => {
    const result = await service.verifyAndStore({
      commitment,
      root,
      leafIndex: 0,
      siblings: [sibling],
    });

    expect(result).toMatchObject({
      verified: true,
      network: 'testnet',
      contractId: 'C_ANCHOR',
      root,
      commitment,
      leafIndex: 0,
      rootRecordedAtLedger: 81,
    });
    expect(contractService.verifyAnchorRoot).toHaveBeenCalledWith(root);
    expect(repository.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ network: 'testnet', contractId: 'C_ANCHOR' }),
      ['network', 'contractId', 'root', 'commitment', 'leafIndex'],
    );
  });

  it('does not query or persist a proof whose path does not match the root', async () => {
    const result = await service.verifyAndStore({
      commitment,
      root,
      leafIndex: 0,
      siblings: ['33'.repeat(32)],
    });

    expect(result).toMatchObject({
      verified: false,
      reason: 'proof_mismatch',
    });
    expect(contractService.verifyAnchorRoot).not.toHaveBeenCalled();
    expect(repository.upsert).not.toHaveBeenCalled();
  });

  it('does not persist a valid path when the root was never recorded on-chain', async () => {
    contractService.verifyAnchorRoot.mockResolvedValue(null);

    const result = await service.verifyAndStore({
      commitment,
      root,
      leafIndex: 0,
      siblings: [sibling],
    });

    expect(result).toMatchObject({
      verified: false,
      reason: 'root_not_recorded',
    });
    expect(repository.upsert).not.toHaveBeenCalled();
  });

  it('propagates RPC outages instead of reporting an invalid proof', async () => {
    contractService.verifyAnchorRoot.mockRejectedValue(
      new Error('RPC unavailable'),
    );

    await expect(
      service.verifyAndStore({
        commitment,
        root,
        leafIndex: 0,
        siblings: [sibling],
      }),
    ).rejects.toThrow('RPC unavailable');
    expect(repository.upsert).not.toHaveBeenCalled();
  });

  it('creates a versioned receipt only for a root recorded on-chain', async () => {
    repository.find.mockResolvedValue([
      {
        network: 'testnet',
        contractId: 'C_ANCHOR',
        commitment,
        root,
        leafIndex: '0',
        siblings: [sibling],
      } as StellarAnchorProof,
    ]);

    const result = await service.createReceipt(commitment);

    expect(result).toMatchObject({
      verified: true,
      receipt: {
        schemaVersion: '1',
        network: 'testnet',
        contractId: 'C_ANCHOR',
        commitment,
        root,
        leafIndex: 0,
        siblings: [sibling],
        ledgerSequence: 81,
        receiptHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      },
    });
    expect(JSON.stringify(result)).not.toContain('confession text');
    expect(JSON.stringify(result)).not.toContain('userId');
  });

  it('rejects mismatched proof paths and roots without issuing a receipt', async () => {
    repository.find.mockResolvedValue([
      {
        network: 'testnet',
        contractId: 'C_ANCHOR',
        commitment,
        root,
        leafIndex: '0',
        siblings: ['33'.repeat(32)],
      } as StellarAnchorProof,
    ]);

    await expect(service.createReceipt(commitment)).resolves.toEqual({
      verified: false,
      reason: 'proof_mismatch',
    });
    expect(contractService.verifyAnchorRoot).not.toHaveBeenCalled();
  });

  it('rejects roots that are not recorded in finalized contract state', async () => {
    repository.find.mockResolvedValue([
      {
        network: 'testnet',
        contractId: 'C_ANCHOR',
        commitment,
        root,
        leafIndex: '0',
        siblings: [sibling],
      } as StellarAnchorProof,
    ]);
    contractService.verifyAnchorRoot.mockResolvedValue(null);

    await expect(service.createReceipt(commitment)).resolves.toEqual({
      verified: false,
      reason: 'root_not_recorded',
    });
  });

  it('rejects a root without a positive finalized ledger sequence', async () => {
    repository.find.mockResolvedValue([
      {
        network: 'testnet',
        contractId: 'C_ANCHOR',
        commitment,
        root,
        leafIndex: '0',
        siblings: [sibling],
      } as StellarAnchorProof,
    ]);
    contractService.verifyAnchorRoot.mockResolvedValue(0);

    await expect(service.createReceipt(commitment)).resolves.toEqual({
      verified: false,
      reason: 'unfinalized_root',
    });
  });

  describe('verifyReceipt', () => {
    let receipt: Record<string, unknown>;

    beforeEach(async () => {
      repository.find.mockResolvedValue([
        {
          network: 'testnet',
          contractId: 'C_ANCHOR',
          commitment,
          root,
          leafIndex: '0',
          siblings: [sibling],
        } as StellarAnchorProof,
      ]);
      const created = await service.createReceipt(commitment);
      if (!created.verified) {
        throw new Error('Expected fixture receipt to be created');
      }
      receipt = created.receipt;
      contractService.verifyAnchorRoot.mockClear();
    });

    it('verifies a valid receipt against the configured network and ledger', async () => {
      await expect(service.verifyReceipt(receipt)).resolves.toMatchObject({
        verified: true,
        receipt: { schemaVersion: '1', network: 'testnet', ledgerSequence: 81 },
      });
    });

    it('returns stable failures for malformed hashes and unsupported schemas', async () => {
      await expect(
        service.verifyReceipt({ ...receipt, root: 'not-a-hash' }),
      ).resolves.toEqual({ verified: false, reason: 'malformed_hash' });
      await expect(
        service.verifyReceipt({ ...receipt, schemaVersion: '2' }),
      ).resolves.toEqual({
        verified: false,
        reason: 'unsupported_schema_version',
      });
      expect(contractService.verifyAnchorRoot).not.toHaveBeenCalled();
    });

    it('rejects receipts from a different network without querying the contract', async () => {
      await expect(
        service.verifyReceipt({ ...receipt, network: 'mainnet' }),
      ).resolves.toEqual({ verified: false, reason: 'network_mismatch' });
      expect(contractService.verifyAnchorRoot).not.toHaveBeenCalled();
    });

    it('rejects a receipt whose ledger differs from the recorded root ledger', async () => {
      contractService.verifyAnchorRoot.mockResolvedValue(82);
      await expect(service.verifyReceipt(receipt)).resolves.toEqual({
        verified: false,
        reason: 'ledger_mismatch',
      });
    });
  });
});
