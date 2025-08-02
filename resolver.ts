import { 
  createPublicClient, 
  createWalletClient, 
  http,
  parseAbi,
  encodeAbiParameters,
  parseAbiParameters,
  keccak256,
  toHex,
  encodeFunctionData
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import type { 
  ResolverParams, 
  ResolverOptions, 
  SwapSecret, 
  ChainConfig, 
  SwapStorage 
} from './types';
import { FileSwapStorage } from './storage';

// ABI for HTLC contract interactions
const HTLC_ABI = parseAbi([
  'function initiateSwap(bytes32 secretHash, address recipient, uint256 amount, uint256 endtime, string calldata targetChain, string calldata targetAddress) external returns (bytes32)',
  'function withdraw(bytes32 lockContractId, string calldata preimage) external',
  'function refund(bytes32 lockContractId) external',
  'function completeSwap(string calldata sourceChain, string calldata sourceAddress, address destinationAddress, uint256 amount, string calldata preimage) external',
  'function getLockContract(bytes32 lockContractId) external view returns (bytes32 secretHash, address recipient, address sender, uint256 amount, uint256 endtime, bool withdrawn, bool refunded, string preimage)',
  'event SwapInitiated(bytes32 indexed lockContractId, bytes32 secretHash, address indexed recipient, address indexed sender, uint256 amount, uint256 endtime, string targetChain, string targetAddress)',
  'event SwapWithdrawn(bytes32 indexed lockContractId, string preimage)',
  'event SwapRefunded(bytes32 indexed lockContractId)',
  'event CrossChainSwapCompleted(bytes32 lockContractId, string sourceChain, string sourceAddress, address destinationAddress, uint256 amount, string preimage)'
]);

/**
 * Cross-chain 1inch Fusion Resolver for Etherlink-NEAR swaps
 */
export class CrossChainResolver {
  private storage: SwapStorage;
  private etherlinkConfig: ChainConfig;
  private privateKey: string;
  
  constructor(
    etherlinkConfig: ChainConfig, 
    privateKey: string,
    storage?: SwapStorage
  ) {
    this.etherlinkConfig = etherlinkConfig;
    this.privateKey = privateKey;
    this.storage = storage || new FileSwapStorage();
    
    // Ensure storage is initialized
    if (this.storage instanceof FileSwapStorage) {
      (this.storage as FileSwapStorage).init().catch(console.error);
    }
  }
  
  /**
   * Calculate the lockContractId for a swap
   */
  public calculateLockContractId(params: ResolverParams): string {
    // Encode parameters according to 1inch Fusion pattern
    const encoded = encodeAbiParameters(
      parseAbiParameters('bytes32, address, address, uint256, uint256, string, string'),
      [
        params.secretHash as `0x${string}`, 
        params.destinationAddress as `0x${string}`, 
        params.sourceAddress as `0x${string}`, 
        params.amount, 
        params.expiry, 
        params.destinationChain, 
        params.targetAddressOnDestination || ''
      ]
    );
    
    // Generate keccak256 hash for the lockContractId
    return keccak256(encoded);
  }
  
  /**
   * Initiate a cross-chain swap from Etherlink to destination chain
   */
  public async initiateSwap(params: ResolverParams, options?: ResolverOptions): Promise<string> {
    try {
      // Create wallet client for Etherlink
      const account = privateKeyToAccount(this.privateKey as `0x${string}`);
      const client = createWalletClient({
        account,
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Create public client for nonce retrieval
      const publicClient = createPublicClient({
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Get the latest nonce
      const nonce = await publicClient.getTransactionCount({
        address: account.address,
        blockTag: 'pending'
      });
      
      console.log(`[initiateSwap] Using nonce: ${nonce} for address ${account.address}`);
      
      // Prepare transaction
      const tx = await client.writeContract({
        address: this.etherlinkConfig.htlcAddress as `0x${string}`,
        abi: HTLC_ABI,
        functionName: 'initiateSwap',
        args: [
          params.secretHash as `0x${string}`, 
          params.destinationAddress as `0x${string}`, 
          params.amount, 
          params.expiry, 
          params.destinationChain, 
          params.targetAddressOnDestination || params.destinationAddress
        ],
        gas: options?.gasLimit,
        nonce: nonce,
        maxFeePerGas: options?.maxFeePerGas,
        maxPriorityFeePerGas: options?.maxPriorityFeePerGas
      });
      
      // Store the swap details
      await this.storage.saveSwap(params);
      
      return tx;
    } catch (err) {
      console.error('Failed to initiate swap:', err);
      throw err;
    }
  }
  
  /**
   * Complete a swap that was initiated on NEAR
   */
  public async completeSwap(
    sourceChain: string,
    sourceAddress: string,
    destinationAddress: string,
    amount: bigint,
    preimage: string,
    options?: ResolverOptions
  ): Promise<string> {
    try {
      // Create wallet client for Etherlink
      const account = privateKeyToAccount(this.privateKey as `0x${string}`);
      const client = createWalletClient({
        account,
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Create public client for nonce retrieval
      const publicClient = createPublicClient({
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Get the latest nonce
      const nonce = await publicClient.getTransactionCount({
        address: account.address,
        blockTag: 'pending'
      });
      
      console.log(`[completeSwap] Using nonce: ${nonce} for address ${account.address}`);
      
      // Prepare transaction
      const tx = await client.writeContract({
        address: this.etherlinkConfig.htlcAddress as `0x${string}`,
        abi: HTLC_ABI,
        functionName: 'completeSwap',
        args: [
          sourceChain,
          sourceAddress || '',
          destinationAddress as `0x${string}`,
          amount,
          preimage
        ],
        gas: options?.gasLimit,
        nonce: nonce,
        maxFeePerGas: options?.maxFeePerGas,
        maxPriorityFeePerGas: options?.maxPriorityFeePerGas
      });
      
      // Generate a unique swap ID for tracking
      const swapId = keccak256(
        encodeAbiParameters(
          parseAbiParameters('string, string, address, uint256, string'),
          [sourceChain, sourceAddress || '', destinationAddress as `0x${string}`, amount, preimage]
        )
      );
      
      // Store the secret
      await this.storage.saveSecret({
        swapId,
        preimage
      });
      
      return tx;
    } catch (err) {
      console.error('Failed to complete swap:', err);
      throw err;
    }
  }
  
  /**
   * Withdraw funds from a swap using the secret preimage
   */
  public async withdraw(lockContractId: string, preimage: string, options?: ResolverOptions): Promise<string> {
    try {
      // Create wallet client for Etherlink
      const account = privateKeyToAccount(this.privateKey as `0x${string}`);
      const client = createWalletClient({
        account,
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Create public client for nonce retrieval
      const publicClient = createPublicClient({
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Get the latest nonce
      const nonce = await publicClient.getTransactionCount({
        address: account.address,
        blockTag: 'pending'
      });
      
      console.log(`[withdraw] Using nonce: ${nonce} for address ${account.address}`);
      
      // Prepare transaction
      const tx = await client.writeContract({
        address: this.etherlinkConfig.htlcAddress as `0x${string}`,
        abi: HTLC_ABI,
        functionName: 'withdraw',
        args: [
          lockContractId as `0x${string}`,
          preimage
        ],
        gas: options?.gasLimit,
        nonce: nonce,
        maxFeePerGas: options?.maxFeePerGas,
        maxPriorityFeePerGas: options?.maxPriorityFeePerGas
      });
      
      // Store the secret
      await this.storage.saveSecret({
        swapId: lockContractId,
        preimage
      });
      
      return tx;
    } catch (err) {
      console.error('Failed to withdraw swap:', err);
      throw err;
    }
  }
  
  /**
   * Refund a swap after timeout
   */
  public async refund(lockContractId: string, options?: ResolverOptions): Promise<string> {
    try {
      // Create wallet client for Etherlink
      const account = privateKeyToAccount(this.privateKey as `0x${string}`);
      const client = createWalletClient({
        account,
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Create public client for nonce retrieval
      const publicClient = createPublicClient({
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Get the latest nonce
      const nonce = await publicClient.getTransactionCount({
        address: account.address,
        blockTag: 'pending'
      });
      
      console.log(`[refund] Using nonce: ${nonce} for address ${account.address}`);
      
      // Prepare transaction
      const tx = await client.writeContract({
        address: this.etherlinkConfig.htlcAddress as `0x${string}`,
        abi: HTLC_ABI,
        functionName: 'refund',
        args: [lockContractId as `0x${string}`],
        gas: options?.gasLimit,
        nonce: nonce,
        maxFeePerGas: options?.maxFeePerGas,
        maxPriorityFeePerGas: options?.maxPriorityFeePerGas
      });
      
      return tx;
    } catch (err) {
      console.error('Failed to refund swap:', err);
      throw err;
    }
  }
  
  /**
   * Get details about a swap by its lockContractId
   */
  public async getSwapDetails(lockContractId: string): Promise<any> {
    try {
      // Create public client for Etherlink
      const client = createPublicClient({
        chain: {
          id: this.etherlinkConfig.chainId,
          name: 'Etherlink',
          nativeCurrency: {
            name: 'Etherlink Ether',
            symbol: 'ETH',
            decimals: 18
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] }
          }
        },
        transport: http()
      });
      
      // Get lock contract details
      const result = await client.readContract({
        address: this.etherlinkConfig.htlcAddress as `0x${string}`,
        abi: HTLC_ABI,
        functionName: 'getLockContract',
        args: [lockContractId as `0x${string}`]
      });
      
      return {
        secretHash: result[0],
        recipient: result[1],
        sender: result[2],
        amount: result[3],
        endtime: result[4],
        withdrawn: result[5],
        refunded: result[6],
        preimage: result[7]
      };
    } catch (err) {
      console.error('Failed to get swap details:', err);
      throw err;
    }
  }
}
