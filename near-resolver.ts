// NEAR resolver for cross-chain swaps
import * as nearAPI from "near-api-js"
import * as crypto from "crypto"
import { toHex } from "viem"
import { ResolverParams, SwapSecret } from "./types"
import { FileSwapStorage } from "./storage"

// NEAR configuration types
export interface NearConfig {
  networkId: string
  nodeUrl: string
  htlcContract: string
  tokenContract: string
}

/**
 * Cross-chain resolver for NEAR-Etherlink swaps
 */
export class NearResolver {
  private config: NearConfig
  private accountId: string
  private keyPair: nearAPI.utils.KeyPair | null = null
  private near: nearAPI.Near | null = null
  private account: nearAPI.Account | null = null
  private storage: FileSwapStorage

  constructor(
    nearConfig: NearConfig,
    accountId: string,
    privateKey?: string, // NEAR private key (optional)
    storage?: FileSwapStorage
  ) {
    this.config = nearConfig
    this.accountId = accountId
    this.storage = storage || new FileSwapStorage()

    // Initialize NEAR connection and account
    this.init(privateKey).catch(console.error)
  }

  /**
   * Initialize NEAR connection and account
   */
  private async init(privateKey?: string) {
    try {
      // Initialize keystore
      const keyStore = new nearAPI.keyStores.InMemoryKeyStore()

      // If private key is provided, create and add key pair to keystore
      if (privateKey) {
        this.keyPair = nearAPI.utils.KeyPair.fromString(privateKey)
        await keyStore.setKey(
          this.config.networkId,
          this.accountId,
          this.keyPair
        )
      }

      // Initialize NEAR connection
      this.near = await nearAPI.connect({
        networkId: this.config.networkId,
        nodeUrl: this.config.nodeUrl,
        deps: { keyStore },
      })

      // Initialize account object
      this.account = await this.near.account(this.accountId)

      console.log(`NEAR account initialized: ${this.accountId}`)
    } catch (error) {
      console.error("Failed to initialize NEAR connection:", error)
      throw error
    }
  }

  /**
   * Generate a random secret for use in HTLC
   */
  public generateSecret(): string {
    return toHex(crypto.randomBytes(32))
  }

  /**
   * Calculate SHA-256 hash of a secret
   */
  public calculateSecretHash(secret: string): string {
    // Remove 0x prefix if present for hashing
    const secretBytes = Buffer.from(secret.replace("0x", ""), "hex")
    return "0x" + crypto.createHash("sha256").update(secretBytes).digest("hex")
  }

  /**
   * Initiate a swap from NEAR to Etherlink
   */
  public async initiateSwap(params: ResolverParams): Promise<string> {
    if (!this.account) {
      throw new Error("NEAR account not initialized")
    }

    try {
      // First approve tokens to the HTLC contract
      await this.approveTokens(params.amount)

      // Format swap parameters for NEAR contract
      const nearParams = {
        swap_id: params.swapId.replace("0x", ""),
        receiver_id:
          params.targetAddressOnDestination || params.destinationAddress,
        amount: params.amount.toString(),
        hashlock: params.secretHash.replace("0x", ""),
        timelock: params.expiry.toString(),
      }

      // Call NEAR HTLC contract to create swap
      const result = await this.account.functionCall({
        contractId: this.config.htlcContract,
        methodName: "create_swap",
        args: nearParams,
        gas: "300000000000000", // 300 TGas
      })

      // Store swap in local storage
      await this.storage.saveSwap(params)

      // Return transaction hash
      return result.transaction.hash
    } catch (error) {
      console.error("Failed to initiate swap on NEAR:", error)
      throw error
    }
  }

  /**
   * Approve tokens for the HTLC contract to use
   */
  private async approveTokens(amount: bigint): Promise<string> {
    if (!this.account) {
      throw new Error("NEAR account not initialized")
    }

    try {
      // Call token contract to approve spending
      const result = await this.account.functionCall({
        contractId: this.config.tokenContract,
        methodName: "ft_approve",
        args: {
          account_id: this.config.htlcContract,
          amount: amount.toString(),
        },
        gas: "300000000000000", // 300 TGas
        attachedDeposit: "1", // 1 yoctoNEAR for storage
      })

      return result.transaction.hash
    } catch (error) {
      console.error("Failed to approve tokens on NEAR:", error)
      throw error
    }
  }

  /**
   * Claim tokens on NEAR using the revealed secret
   */
  public async claimSwap(swapId: string, preimage: string): Promise<string> {
    if (!this.account) {
      throw new Error("NEAR account not initialized")
    }

    try {
      // Format claim parameters for NEAR contract
      const claimParams = {
        swap_id: swapId.replace("0x", ""),
        preimage: preimage.replace("0x", ""),
      }

      // Call NEAR HTLC contract to claim tokens using the withdraw method
      const result = await this.account.functionCall({
        contractId: this.config.htlcContract,
        methodName: "withdraw",
        args: claimParams,
        gas: "300000000000000", // 300 TGas
      })

      // Save the revealed secret
      await this.storage.saveSecret({
        swapId,
        preimage,
      })

      return result.transaction.hash
    } catch (error) {
      console.error("Failed to claim swap on NEAR:", error)
      throw error
    }
  }

  /**
   * Refund a swap on NEAR after timeout
   */
  public async refundSwap(swapId: string): Promise<string> {
    if (!this.account) {
      throw new Error("NEAR account not initialized")
    }

    try {
      // Format refund parameters for NEAR contract
      const refundParams = {
        swap_id: swapId.replace("0x", ""),
      }

      // Call NEAR HTLC contract to refund tokens
      const result = await this.account.functionCall({
        contractId: this.config.htlcContract,
        methodName: "refund",
        args: refundParams,
        gas: "300000000000000", // 300 TGas
      })

      return result.transaction.hash
    } catch (error) {
      console.error("Failed to refund swap on NEAR:", error)
      throw error
    }
  }

  /**
   * Get details about a swap on NEAR
   */
  public async getSwapDetails(swapId: string): Promise<any> {
    if (!this.near) {
      throw new Error("NEAR connection not initialized")
    }

    try {
      // Create view-only account
      const provider = new nearAPI.providers.JsonRpcProvider(
        this.config.nodeUrl
      )

      // Format swap ID for NEAR contract
      const formattedSwapId = swapId.replace("0x", "")

      // Query NEAR contract for swap details
      const result = await provider.query({
        request_type: "call_function",
        account_id: this.config.htlcContract,
        method_name: "get_swap",
        args_base64: Buffer.from(
          JSON.stringify({ swap_id: formattedSwapId })
        ).toString("base64"),
        finality: "optimistic",
      })

      // Parse and return result
      // @ts-ignore - result.result is a Uint8Array that needs to be decoded
      const decodedResult = JSON.parse(Buffer.from(result.result).toString())
      return decodedResult
    } catch (error) {
      console.error("Failed to get swap details on NEAR:", error)
      throw error
    }
  }
}
