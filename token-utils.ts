// Token utilities for approvals and transfers
import { createWalletClient, http, parseAbi, createPublicClient } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import type { ChainConfig } from "./types"

// ERC20 Token ABI for approvals and transfers
const ERC20_ABI = parseAbi([
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function allowance(address owner, address spender) external view returns (uint256)",
  "function balanceOf(address account) external view returns (uint256)",
  "function transfer(address recipient, uint256 amount) external returns (bool)",
])

/**
 * Utility class for token operations
 */
export class TokenUtils {
  private etherlinkConfig: ChainConfig
  private tokenAddress: string
  private privateKey: string

  constructor(
    etherlinkConfig: ChainConfig,
    tokenAddress: string,
    privateKey: string
  ) {
    this.etherlinkConfig = etherlinkConfig
    this.tokenAddress = tokenAddress
    this.privateKey = privateKey
  }

  /**
   * Approve tokens for the HTLC contract to use
   */
  public async approveTokens(amount: bigint): Promise<string> {
    try {
      // Create wallet client
      const account = privateKeyToAccount(this.privateKey as `0x${string}`)
      const client = createWalletClient({
        account,
        chain: {
          id: this.etherlinkConfig.chainId,
          name: "Etherlink",
          nativeCurrency: {
            name: "Etherlink Ether",
            symbol: "ETH",
            decimals: 18,
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] },
          },
        },
        transport: http(),
      })

      // Send approval transaction
      const tx = await client.writeContract({
        address: this.tokenAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: "approve",
        args: [this.etherlinkConfig.htlcAddress as `0x${string}`, amount],
      })

      return tx
    } catch (err) {
      console.error("Failed to approve tokens:", err)
      throw err
    }
  }

  /**
   * Check token balance
   */
  public async getBalance(address: string): Promise<bigint> {
    try {
      // Create public client for read operations
      const publicClient = createPublicClient({
        chain: {
          id: this.etherlinkConfig.chainId,
          name: "Etherlink",
          nativeCurrency: {
            name: "Etherlink Ether",
            symbol: "ETH",
            decimals: 18,
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] },
          },
        },
        transport: http(),
      })

      // Get balance
      const balance = await publicClient.readContract({
        address: this.tokenAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: "balanceOf",
        args: [address as `0x${string}`],
      })

      return balance
    } catch (err) {
      console.error("Failed to get balance:", err)
      throw err
    }
  }

  /**
   * Check allowance
   */
  public async getAllowance(owner: string, spender: string): Promise<bigint> {
    try {
      // Create public client for read operations
      const publicClient = createPublicClient({
        chain: {
          id: this.etherlinkConfig.chainId,
          name: "Etherlink",
          nativeCurrency: {
            name: "Etherlink Ether",
            symbol: "ETH",
            decimals: 18,
          },
          rpcUrls: {
            default: { http: [this.etherlinkConfig.rpcUrl] },
          },
        },
        transport: http(),
      })

      // Get allowance
      const allowance = await publicClient.readContract({
        address: this.tokenAddress as `0x${string}`,
        abi: ERC20_ABI,
        functionName: "allowance",
        args: [owner as `0x${string}`, spender as `0x${string}`],
      })

      return allowance
    } catch (err) {
      console.error("Failed to get allowance:", err)
      throw err
    }
  }
}
