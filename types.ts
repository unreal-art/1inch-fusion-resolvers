// 1inch Fusion cross-chain resolver types

export interface CrossChainSwapInfo {
  // Etherlink side
  lockContractId: string;
  secretHash: string;
  recipient: string;
  sender: string;
  amount: bigint;
  endtime: bigint;
  targetChain: string;
  targetAddress: string;
}

export interface ResolverParams {
  swapId: string;           // Unique ID for this swap
  sourceChain: string;      // Source chain (Etherlink or NEAR)
  sourceAddress: string;    // Source address on the source chain
  destinationChain: string; // Destination chain (NEAR or Etherlink)
  destinationAddress: string; // Recipient address on the destination chain
  targetAddressOnDestination?: string; // Actual address/account on destination chain (e.g. NEAR account ID)
  amount: bigint;           // Amount to swap
  secretHash: string;       // Hash of the secret
  expiry: bigint;           // Timestamp when the swap expires
}

export interface ResolverOptions {
  gasLimit?: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
}

export interface SwapSecret {
  swapId: string;
  preimage: string; // The revealed secret
}

export interface ChainConfig {
  rpcUrl: string;
  htlcAddress: string;
  chainId: number;
}

// Status of a cross-chain swap
export enum SwapStatus {
  PENDING = 'PENDING',
  INITIATED = 'INITIATED',
  COMPLETED = 'COMPLETED',
  REFUNDED = 'REFUNDED',
  EXPIRED = 'EXPIRED',
  FAILED = 'FAILED'
}

// Storage interface for persisting swap data
export interface SwapStorage {
  saveSwap(params: ResolverParams): Promise<void>;
  getSwap(swapId: string): Promise<ResolverParams | null>;
  updateSwapStatus(swapId: string, status: SwapStatus): Promise<void>;
  saveSecret(swapSecret: SwapSecret): Promise<void>;
  getSecret(swapId: string): Promise<string | null>;
  listPendingSwaps(): Promise<ResolverParams[]>;
}
