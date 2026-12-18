import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StellarConfigService } from './stellar-config.service';
import { ContractService } from './contract.service';
import { VerifyAnchorProofDto } from './dto/verify-anchor-proof.dto';
import { StellarAnchorProof } from './entities/stellar-anchor-proof.entity';
import {
  MAX_ANCHOR_PROOF_DEPTH,
  verifyAnchorInclusionProof,
} from './anchor-inclusion-proof';

export interface AnchorReceipt {
  schemaVersion: '1';
  network: string;
  contractId: string;
  commitment: string;
  root: string;
  leafIndex: number;
  siblings: string[];
  ledgerSequence: number;
  receiptHash: string;
}

export type AnchorReceiptResult =
  | { verified: true; receipt: AnchorReceipt }
  | {
      verified: false;
      reason:
        | 'proof_not_found'
        | 'proof_mismatch'
        | 'root_not_recorded'
        | 'unfinalized_root';
    };

export type AnchorReceiptVerificationResult =
  | { verified: true; receipt: AnchorReceipt }
  | {
      verified: false;
      reason:
        | 'malformed_receipt'
        | 'malformed_hash'
        | 'unsupported_schema_version'
        | 'network_mismatch'
        | 'contract_mismatch'
        | 'proof_mismatch'
        | 'root_not_recorded'
        | 'ledger_mismatch'
        | 'receipt_hash_mismatch';
    };

const isHash = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value);

function hashReceiptPayload(
  payload: Omit<AnchorReceipt, 'receiptHash'>,
): string {
  return createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');
}

@Injectable()
export class AnchorProofService {
  constructor(
    private readonly stellarConfig: StellarConfigService,
    private readonly contractService: ContractService,
    @InjectRepository(StellarAnchorProof)
    private readonly proofRepository: Repository<StellarAnchorProof>,
  ) {}

  async verifyAndStore(dto: VerifyAnchorProofDto) {
    const identity = this.getIdentity();
    const proof = {
      commitment: dto.commitment.toLowerCase(),
      root: dto.root.toLowerCase(),
      leafIndex: dto.leafIndex,
      siblings: dto.siblings.map((sibling) => sibling.toLowerCase()),
    };

    if (!verifyAnchorInclusionProof(proof)) {
      return {
        verified: false,
        reason: 'proof_mismatch' as const,
        ...identity,
        ...proof,
      };
    }

    const rootRecordedAtLedger = await this.contractService.verifyAnchorRoot(
      proof.root,
    );
    if (rootRecordedAtLedger === null) {
      return {
        verified: false,
        reason: 'root_not_recorded' as const,
        ...identity,
        ...proof,
      };
    }

    await this.proofRepository.upsert(
      {
        ...identity,
        ...proof,
        leafIndex: String(proof.leafIndex),
      },
      ['network', 'contractId', 'root', 'commitment', 'leafIndex'],
    );

    return {
      verified: true,
      ...identity,
      ...proof,
      rootRecordedAtLedger,
    };
  }

  async getVerifiedProofs(commitment: string) {
    const normalizedCommitment = commitment.toLowerCase();
    const identity = this.getIdentity();
    const proofs = await this.proofRepository.find({
      where: { ...identity, commitment: normalizedCommitment },
      order: { createdAt: 'DESC' },
      take: 20,
    });

    return Promise.all(
      proofs.map(async (proof) => {
        const rootRecordedAtLedger =
          await this.contractService.verifyAnchorRoot(proof.root);
        const validPath = verifyAnchorInclusionProof({
          commitment: proof.commitment,
          root: proof.root,
          leafIndex: Number(proof.leafIndex),
          siblings: proof.siblings,
        });
        return {
          ...proof,
          leafIndex: Number(proof.leafIndex),
          verified: validPath && rootRecordedAtLedger !== null,
          reason: !validPath
            ? 'proof_mismatch'
            : rootRecordedAtLedger === null
              ? 'root_not_recorded'
              : null,
          rootRecordedAtLedger,
        };
      }),
    );
  }

  async createReceipt(commitment: string): Promise<AnchorReceiptResult> {
    const proofs = await this.getVerifiedProofs(commitment);
    if (proofs.length === 0) {
      return { verified: false, reason: 'proof_not_found' };
    }

    const verifiedProof = proofs.find((proof) => proof.verified);
    if (!verifiedProof) {
      return {
        verified: false,
        reason: proofs.some((proof) => proof.reason === 'root_not_recorded')
          ? 'root_not_recorded'
          : 'proof_mismatch',
      };
    }

    const ledgerSequence = verifiedProof.rootRecordedAtLedger;
    if (
      ledgerSequence === null ||
      !Number.isSafeInteger(ledgerSequence) ||
      ledgerSequence <= 0
    ) {
      return { verified: false, reason: 'unfinalized_root' };
    }

    const receiptPayload = {
      schemaVersion: '1' as const,
      network: verifiedProof.network,
      contractId: verifiedProof.contractId,
      commitment: verifiedProof.commitment,
      root: verifiedProof.root,
      leafIndex: verifiedProof.leafIndex,
      siblings: verifiedProof.siblings,
      ledgerSequence,
    };
    const receiptHash = hashReceiptPayload(receiptPayload);

    return {
      verified: true,
      receipt: { ...receiptPayload, receiptHash },
    };
  }

  async verifyReceipt(
    input: unknown,
  ): Promise<AnchorReceiptVerificationResult> {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return { verified: false, reason: 'malformed_receipt' };
    }

    const candidate = input as Record<string, unknown>;
    if (candidate.schemaVersion !== '1') {
      return { verified: false, reason: 'unsupported_schema_version' };
    }
    if (
      !isHash(candidate.commitment) ||
      !isHash(candidate.root) ||
      !isHash(candidate.receiptHash) ||
      !Array.isArray(candidate.siblings) ||
      candidate.siblings.length > MAX_ANCHOR_PROOF_DEPTH ||
      !candidate.siblings.every(isHash)
    ) {
      return { verified: false, reason: 'malformed_hash' };
    }
    if (
      typeof candidate.network !== 'string' ||
      typeof candidate.contractId !== 'string' ||
      typeof candidate.leafIndex !== 'number' ||
      !Number.isSafeInteger(candidate.leafIndex) ||
      candidate.leafIndex < 0 ||
      candidate.leafIndex > 0xffff_ffff ||
      typeof candidate.ledgerSequence !== 'number' ||
      !Number.isSafeInteger(candidate.ledgerSequence) ||
      candidate.ledgerSequence <= 0
    ) {
      return { verified: false, reason: 'malformed_receipt' };
    }

    const receipt: AnchorReceipt = {
      schemaVersion: '1',
      network: candidate.network,
      contractId: candidate.contractId,
      commitment: candidate.commitment.toLowerCase(),
      root: candidate.root.toLowerCase(),
      leafIndex: candidate.leafIndex,
      siblings: (candidate.siblings as string[]).map((sibling) =>
        sibling.toLowerCase(),
      ),
      ledgerSequence: candidate.ledgerSequence,
      receiptHash: candidate.receiptHash.toLowerCase(),
    };
    const identity = this.getIdentity();
    if (receipt.network !== identity.network) {
      return { verified: false, reason: 'network_mismatch' };
    }
    if (receipt.contractId !== identity.contractId) {
      return { verified: false, reason: 'contract_mismatch' };
    }
    if (
      !verifyAnchorInclusionProof({
        commitment: receipt.commitment,
        root: receipt.root,
        leafIndex: receipt.leafIndex,
        siblings: receipt.siblings,
      })
    ) {
      return { verified: false, reason: 'proof_mismatch' };
    }

    const recordedLedger = await this.contractService.verifyAnchorRoot(
      receipt.root,
    );
    if (recordedLedger === null) {
      return { verified: false, reason: 'root_not_recorded' };
    }
    if (recordedLedger !== receipt.ledgerSequence) {
      return { verified: false, reason: 'ledger_mismatch' };
    }

    const { receiptHash, ...payload } = receipt;
    if (hashReceiptPayload(payload) !== receiptHash) {
      return { verified: false, reason: 'receipt_hash_mismatch' };
    }
    return { verified: true, receipt };
  }

  private getIdentity() {
    return {
      network: this.stellarConfig.getConfig().network,
      contractId: this.stellarConfig.getContractId('confessionAnchor'),
    };
  }
}
