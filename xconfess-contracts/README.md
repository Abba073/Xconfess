# xconfess-contracts

Soroban smart contract for the XConfess platform. Provides tamper-proof
on-chain anchoring of anonymous confession hashes on the Stellar network.

---

## Table of contents

- [What's contract does](#what-the-contract-does)
- [Prerequisites](#prerequisites)
- [Toolchain setup](#toolchain-setup)
- [Project structure](#project-structure)
- [Building](#building)
- [Testing](#testing)
- [Linting and formatting](#linting-and-formatting)
- [Deployment](#deployment)
- [Versioning policy](#versioning-policy)
- [Contract API](#contract-api)
- [Administration](#administration)
- [Architecture notes](#architecture-notes)
- [Threat model](#threat-model)
- [Troubleshooting](#troubleshooting)
- [Receipt verification troubleshooting guide](#receipt-verification-troubleshooting-guide)

---

## What the contract does

`ConfessionAnchor` stores a 32-byte hash of each confession alongside the
client-supplied timestamp and the Stellar ledger sequence number at the time
of anchoring. It enforces uniqueness: the same hash can only be anchored
once. Off-chain content is never stored on-chain — only the hash.

---

## Prerequisites

| Tool | Minimum version | Install |
|------|----------------|---------|
| Rust (stable) | 1.81 | `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \| sh` |
| `wasm32-unknown-unknown` target | — | `rustup target add wasm32-unknown-unknown` |
| `stellar` CLI (Stellar CLI) | 22.0.0 | See [Stellar CLI docs](https://developers.stellar.org/docs/smart-contracts/getting-started/setup) |
| Node.js | 18.0.0 | [nodejs.org](https://nodejs.org) |
| npm | 9.0.0 | Bundled with Node 18+ |

> **Note:** The `stellar` CLI was previously called `soroban`. All commands
> below use the current `stellar contract ...` form. If you have an older
> install run `stellar --version` and upgrade if it reports < 22.0.0.

---

## Toolchain setup

Run this once on a fresh machine. All commands are idempotent.

```bash
# 1. Install Rust (skip if already installed)
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"

# 2. Add the Soroban WASM compilation target
rustup target add wasm32-unknown-unknown

# 3. Install the Stellar CLI
cargo install --locked stellar-cli --version 22.0.0 --features opt

# 4. Verify the toolchain
rustc --version          # expect: rustc 1.81.x or later
stellar --version        # expect: stellar 22.0.0
```

After installing, return to the **monorepo root** and run:

```bash
npm install
```

npm workspaces will resolve `xconfess-backend` and `xconfess-contracts`
together. The contract workspace has no npm dependencies of its own —
`npm install` is a no-op for it, but the presence of `package.json` lets
npm scripts at the root delegate to it uniformly.

---

## Project structure

```
xconfess-contracts/
├── Cargo.toml                          # Rust package manifest and build profile
├── package.json                        # npm shim — delegates all scripts to cargo
├── README.md                           # This file
├── rust-toolchain.toml                 # Pins Rust stable channel for CI reproducibility
├── src/
│   ├── lib.rs                          # ConfessionAnchor contract entry point
│   └── access_control.rs              # Role management module (owner / admin)
└── test/
    ├── access_control.rs               # Role guard and event tests
    └── integration/
        └── confession_moderation.rs    # Full lifecycle integration tests
```

---

## Building

### Canonical reproducible flow (recommended)

From the monorepo root, use one script for all contract crates:

```bash
./scripts/contracts-release.sh build
```

This command:

- builds every workspace contract crate in release mode with `--locked`
- targets `wasm32-unknown-unknown` consistently
- verifies all expected `.wasm` outputs exist
- writes `deployments/contract-wasm-manifest.json` with SHA-256 hashes

### Development build (fast, unoptimised)

```bash
# From monorepo root
npm run contract:build

# From xconfess-contracts/ directly
cargo build --target wasm32-unknown-unknown
```

### Release build (optimised WASM for deployment)

```bash
# From monorepo root
npm run contract:build:release

# From xconfess-contracts/ directly
cargo build --release --target wasm32-unknown-unknown
```

The release WASM is written to:

```
xconfess-contracts/target/wasm32-unknown-unknown/release/confession_anchor.wasm
```

### Optimise WASM binary (optional — reduces upload fees)

After a release build, run the Stellar CLI optimiser to strip unused sections:

```bash
npm run optimize --workspace=xconfess-contracts
# or:
stellar contract optimize \
  --wasm target/wasm32-unknown-unknown/release/confession_anchor.wasm
```

The optimised file is written next to the original with an `.optimized.wasm`
suffix.

---

## Testing

### All tests (unit + integration)

```bash
# From monorepo root
npm run contract:test

# From xconfess-contracts/ directly
cargo test
```

**Expected output (clean run):**

```
running 23 tests in src/lib.rs
test anchor_and_verify_confession ... ok
test anchor_height_is_recorded_from_ledger_sequence ... ok
...
test result: ok. 23 passed; 0 failed; 0 ignored
```

### Integration tests only

```bash
# From monorepo root
npm run contract:test:integration

# From xconfess-contracts/ directly
cargo test --test confession_moderation
cargo test --test access_control
```

### Tests with output (useful for gas figures)

```bash
npm run test:verbose --workspace=xconfess-contracts
# or:
cargo test -- --nocapture
```

### Code coverage (optional — requires cargo-tarpaulin)

```bash
# Install once
cargo install cargo-tarpaulin

# Run
npm run test:coverage --workspace=xconfess-contracts
# Coverage report written to xconfess-contracts/coverage/lcov.info
```

### Gas baseline workflow

Gas usage is tracked in `gas-baseline.json` to catch performance regressions.

```bash
# Run gas regression check from monorepo root
./scripts/contracts-gas-checks.sh

# Update baseline after intentional gas changes
./scripts/contracts-gas-checks.sh --update

# Generate gas snapshot (contract-level)
./contracts/scripts/gas-snapshot.sh

# Compare current vs baseline (contract-level)
./contracts/scripts/gas-compare.sh
```

See [docs/soroban-gas-baseline-maintenance.md](../docs/soroban-gas-baseline-maintenance.md) for the full workflow and PR review expectations.

---

## Linting and formatting

```bash
# Lint (all warnings treated as errors — mirrors CI)
npm run contract:lint

# Format code in-place
npm run contract:fmt

# Check formatting without modifying files (used in CI)
npm run contract:fmt:check
```

Clippy rules are inherited from the workspace default. No `#[allow(...)]`
attributes are used in contract code; all lints must be resolved.

---

## Deployment

### Canonical deployment flow (recommended)

Use the same script used for reproducible builds:

```bash
# 1) Build and generate deterministic artifact manifest
./scripts/contracts-release.sh build

# 2) Deploy all contract crates to a network with one command
./scripts/contracts-release.sh deploy --network testnet --source my-deployer-key
```

The deploy step writes network metadata to `deployments/<network>.json`, including:

- deployed contract IDs
- source key alias used for deployment
- crate versions
- wasm SHA-256 hashes

See [`deployments/README.md`](../deployments/README.md) for the deployment
metadata naming convention, commit policy, and redacted example. See
[`docs/contract-release-and-upgrade-runbook.md`](../docs/contract-release-and-upgrade-runbook.md)
for checksum review and post-deployment verification.

### Prerequisites for deployment

1. Generate or import a Stellar keypair:

```bash
stellar keys generate --global my-deployer-key --network testnet
stellar keys address my-deployer-key
```

2. Fund the account on testnet via Friendbot:

```bash
stellar network fund my-deployer-key --network testnet
```

### Deploy to testnet

```bash
# Build + deploy all crates
./scripts/contracts-release.sh build
./scripts/contracts-release.sh deploy --network testnet --source my-deployer-key
```

---

## Versioning policy

Contract versions follow semantic versioning in `Cargo.toml`. Breaking
storage or ABI changes require a major bump and a migration note in the
release runbook.

---

## Contract API

### `anchor_confession(hash: BytesN<32>, timestamp: u64) -> u64`

Anchors a 32-byte confession hash and returns the ledger sequence number
at which it was recorded. Reverts if the hash has already been anchored.

### `verify_confession(hash: BytesN<32>) -> Option<AnchorRecord>`

Returns the stored anchor record for a hash, or `None` if it has not been
anchored. This is a read-only call and is safe to invoke from any client.

### `AnchorRecord`

| Field | Type | Meaning |
|-------|------|---------|
| `hash` | `BytesN<32>` | SHA-256 hash of the off-chain confession content |
| `timestamp` | `u64` | Client-supplied Unix timestamp (seconds) |
| `ledger_height` | `u64` | Stellar ledger sequence at anchoring time |

---

## Administration

Role management (owner / admin) lives in `src/access_control.rs`. Only
authorized roles may perform administrative operations; all other callers
receive an authorization error.

---

## Architecture notes

- Only hashes are stored on-chain; confession content never leaves the client.
- Anchoring is idempotent per hash — a duplicate anchor reverts.
- Verification is a pure read and requires no authorization.

---

## Threat model

- On-chain data is public; treat hashes and timestamps as public metadata.
- Never place secrets, private keys, or raw confession text in contract calls.
- Clients must verify hashes locally before trusting a receipt.

---

## Troubleshooting

See the [Receipt verification troubleshooting guide](#receipt-verification-troubleshooting-guide)
below for receipt-specific failures.

---

## Receipt verification troubleshooting guide

This guide helps users and maintainers distinguish **malformed receipts**,
**wrong networks**, **pending finality**, and **unavailable RPC services**
when verifying a contract receipt. All commands below are **read-only** and
require no secrets or private keys.

### Public receipt fields

A receipt returned by `verify_confession` (or surfaced by the frontend)
contains only public, non-sensitive fields:

| Field | Type | Notes |
|-------|------|-------|
| `hash` | `BytesN<32>` | SHA-256 of the confession content; safe to share |
| `timestamp` | `u64` | Client-supplied Unix timestamp (seconds) |
| `ledger_height` | `u64` | Ledger sequence at anchoring time |
| `contract_id` | `string` | Deployed contract address for the target network |
| `network` | `string` | Network passphrase identifier (`testnet`, `mainnet`, etc.) |
| `tx_hash` | `string` | Transaction hash of the anchoring transaction |

Never include private keys, seed phrases, or raw confession text in a
receipt or in any verification command.

### Safe verification steps (read-only)

1. **Confirm the network** matches the receipt's `network` field:

```bash
stellar network ls
```

2. **Fetch the anchor record** for the hash (read-only simulation):

```bash
stellar contract invoke \
  --id <CONTRACT_ID> \
  --network <NETWORK> \
  -- verify_confession \
  --hash <HASH_HEX>
```

3. **Inspect the anchoring transaction** (read-only):

```bash
stellar tx fetch --network <NETWORK> <TX_HASH>
```

4. **Compare the returned `hash`, `timestamp`, and `ledger_height`** against
the receipt. A mismatch means the receipt does not correspond to on-chain
state.

### User-safe failure meanings

| Symptom | Likely cause | User-safe meaning |
|---------|--------------|-------------------|
| Receipt missing required fields, or `hash` is not 32 bytes | **Malformed receipt** | The receipt is invalid and cannot be verified. Re-request it from the source. |
| `verify_confession` returns `None` on the expected network | **Wrong network** or unanchored hash | The hash is not anchored on this network. Confirm the receipt's `network` and `contract_id`. |
| Transaction exists but `ledger_height` is not yet finalized | **Pending finality** | The anchoring transaction is still confirming. Retry verification after the ledger closes. |
| RPC call times out or returns a connection/service error | **Unavailable RPC service** | The RPC endpoint is unreachable. Retry with backoff or use an alternate RPC endpoint. |
| Authorization error from an admin call | **Authorization boundary** | The caller lacks the required role. Verification itself is read-only and never requires authorization. |

### Retry and failure behavior

- **Malformed receipts** are not retryable — fix or re-request the receipt.
- **Wrong network** is not retryable on the same endpoint — switch to the
  network named in the receipt.
- **Pending finality** is retryable — poll `verify_confession` after the
  next ledger closes.
- **Unavailable RPC** is retryable with exponential backoff and an alternate
  endpoint fallback.

### Privacy and authorization boundaries

- Verification is a pure read and requires no authorization; never send
  private keys or secrets to verify a receipt.
- Receipts contain only public metadata (hash, timestamp, ledger height,
  contract ID, network, tx hash). Do not attach raw confession content.
- Administrative operations are role-gated; a verification failure must
  never be escalated into an admin call.
