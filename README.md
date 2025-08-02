# Cross-Chain Swap Solvers

## Overview

This directory contains TypeScript solvers and utilities for cross-chain token swaps between Etherlink and NEAR networks using Hashed TimeLock Contracts (HTLCs) and 1inch Fusion+ protocol patterns.

## Features

- **Bidirectional Swaps**: Supports both Etherlink→NEAR and NEAR→Etherlink swaps
- **Real On-Chain Transactions**: All scripts execute real on-chain transactions (not simulations)
- **Secret Management**: Secure generation and management of atomic swap secrets
- **ERC20 Token Support**: Built-in utilities for token approvals and balance checks
- **CLI Instructions**: Detailed output with manual NEAR CLI commands when needed

## Prerequisites

- Bun v1.2.5+ (https://bun.sh)
- An Etherlink wallet with testnet ETH and UnrealToken
- A NEAR testnet account (e.g., on testnet)
- Environment variables set up (see below)

## Installation

```bash
bun install
```

## Environment Setup

Create a `.env` file in the root directory with the following:

```
PRIVATE_KEY=0x... # Etherlink wallet private key
NEAR_ACCOUNT_ID=your-account.testnet
NEAR_PRIVATE_KEY=ed25519:... # Optional, for full automation
```

## Usage

### Etherlink → NEAR Swap

```bash
bun run demo.ts
```

This script:
1. Generates a secret and its hash
2. Approves UnrealToken for the HTLC contract
3. Initiates a swap on Etherlink
4. Provides instructions for completing the swap on NEAR

### NEAR → Etherlink Swap

```bash
bun run near-to-etherlink.ts
```

This script:
1. Generates a secret and its hash
2. Initiates a swap on NEAR (automatically if NEAR_PRIVATE_KEY is set)
3. Completes the swap on Etherlink using the secret

### Integration Test

```bash
bun run integration-test.ts
```

This script runs a complete end-to-end test of the cross-chain swap flow, including:
- Token balance checks
- ERC20 allowance verification
- Swap initiation and claiming
- Detailed console output for each step

## Architecture

### Core Components

- `resolver.ts`: Etherlink-side resolver for cross-chain swaps
- `near-resolver.ts`: NEAR-side resolver using near-api-js
- `token-utils.ts`: ERC20 token utilities for approvals and balance checks
- `storage.ts`: File-based storage for swap state and secrets
- `types.ts`: Type definitions for resolvers and swaps
- `config.ts`: Centralized configuration for network and contract addresses

### Swap Flow

1. **Secret Generation**: A random secret is generated and hashed
2. **Source Chain Lock**: Tokens are locked in an HTLC on the source chain
3. **Destination Chain Claim**: The secret is revealed to claim tokens on the destination chain
4. **Optional Refund**: If the swap times out, funds can be reclaimed on the source chain

### Contract Integration

- **Etherlink**: Uses UnrealHTLC.sol compatible with 1inch Fusion pattern
- **NEAR**: Uses a Rust HTLC contract with Chain Signatures integration

## Security Considerations

- **Secrets**: Generated using cryptographically secure random bytes
- **Private Keys**: Loaded from environment variables, never hardcoded
- **Timeouts**: All swaps have configurable timeouts for safety
- **Error Handling**: Comprehensive error checks and fallback instructions

## Development

All scripts are written in TypeScript and are compatible with Bun:

```bash
bun test # Run tests
bun run demo.ts # Run Etherlink→NEAR demo
bun run near-to-etherlink.ts # Run NEAR→Etherlink demo
```
