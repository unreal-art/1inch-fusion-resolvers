#!/usr/bin/env bun

import * as crypto from "crypto"
import fs from "fs"
import path from "path"
import "dotenv/config"
import { CrossChainResolver } from "./resolver"
import { TokenUtils } from "./token-utils"
import type { ResolverParams } from "./types"
import { toHex, parseEther } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { config } from "./config"

// Load deployment info if available
let deploymentInfo
try {
  const deploymentInfoPath = path.join(__dirname, "deployment-info.json")
  if (fs.existsSync(deploymentInfoPath)) {
    deploymentInfo = JSON.parse(fs.readFileSync(deploymentInfoPath, "utf8"))
    console.log("📄 Loaded deployment info:", deploymentInfo)
  }
} catch (err) {
  console.warn("⚠️ Could not load deployment info:", err)
}

// Helper functions
const generateSecret = (): string => {
  return toHex(crypto.randomBytes(32))
}

const calculateSecretHash = (secret: string): string => {
  return toHex(
    crypto
      .createHash("sha256")
      .update(Buffer.from(secret.slice(2), "hex"))
      .digest()
  )
}

// Update config with deployment addresses
config.etherlink.tokenAddress =
  deploymentInfo?.unrealToken || config.etherlink.tokenAddress
config.etherlink.htlcAddress =
  deploymentInfo?.unrealHTLC || config.etherlink.htlcAddress
config.etherlink.bridgeAddress =
  deploymentInfo?.unrealBridge || config.etherlink.bridgeAddress
config.etherlink.chainId = deploymentInfo?.chainId || config.etherlink.chainId
config.near.htlcContract = deploymentInfo?.nearHtlc || config.near.htlcContract
config.near.tokenContract =
  deploymentInfo?.nearToken || config.near.tokenContract

// Get private key from environment
const privateKey = process.env.PRIVATE_KEY
if (!privateKey) {
  console.error("Missing PRIVATE_KEY environment variable")
  process.exit(1)
}

// Get near account ID from environment or use default
const nearAccountId = process.env.NEAR_ACCOUNT_ID || "unrealai.testnet"

async function runEtherlinkToNearTest() {
  console.log("🌉 Testing Etherlink → NEAR Cross-Chain Swap")
  console.log("---------------------------------------")

  // Initialize resolver
  const resolver = new CrossChainResolver(
    {
      rpcUrl: config.etherlink.rpcUrl,
      htlcAddress: config.etherlink.htlcAddress,
      chainId: config.etherlink.chainId,
    },
    privateKey as string
  )

  // Initialize token utils
  const tokenUtils = new TokenUtils(
    {
      rpcUrl: config.etherlink.rpcUrl,
      chainId: config.etherlink.chainId,
      htlcAddress: config.etherlink.htlcAddress, // Required by ChainConfig type
    },
    config.etherlink.tokenAddress,
    privateKey as string
  )

  // Get wallet address from private key
  const account = privateKeyToAccount(privateKey as `0x${string}`)

  // Generate a secret and hash for the atomic swap
  const secret = generateSecret()
  const secretHash = calculateSecretHash(secret)

  // Save the hex versions for display and usage
  const secretHex = secret
  const secretHashHex = secretHash

  console.log(`🔑 Generated secret: ${secret}`)
  console.log(`📝 Secret hash: ${secretHash}`)

  // Prepare swap parameters
  const now = Math.floor(Date.now() / 1000)

  // This is a placeholder EVM address that represents the NEAR recipient on Etherlink
  const placeholderEvmAddress = "0x0000000000000000000000000000000000000001"

  const params: ResolverParams = {
    swapId: toHex(crypto.randomBytes(32)),
    sourceChain: "Etherlink",
    sourceAddress: account.address,
    destinationChain: "NEAR",
    destinationAddress: placeholderEvmAddress, // Must be valid EVM address for on-chain calls
    targetAddressOnDestination: nearAccountId, // NEAR account ID needed by the resolver
    amount: parseEther("0.01"), // Small test amount
    secretHash: secretHashHex,
    expiry: BigInt(now + 3600), // 1 hour from now
  }

  // Store NEAR account separately for cross-chain operations
  const crossChainInfo = {
    nearAccountId,
    nearContract: config.near.htlcContract,
  }

  console.log("\n📋 Swap Parameters:")
  console.log(
    JSON.stringify(
      params,
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    )
  )

  try {
    // Step 1: Check balance
    console.log("\n💰 Step 1: Checking token balance...")
    try {
      const balance = await tokenUtils.getBalance(params.sourceAddress)
      console.log(
        `Token balance: ${balance.toString()} (${Number(balance) / 1e18} tokens)`
      )

      if (balance < params.amount) {
        console.error(
          `❌ Insufficient token balance. Need ${params.amount.toString()} but have ${balance.toString()}`
        )
        return
      }
    } catch (error) {
      console.error("❌ Error checking balance:", error)
      return
    }

    // Step 2: Approve tokens for the swap
    console.log("\n💸 Step 2: Approving tokens for the swap...")
    try {
      // Check allowance first
      const allowance = await tokenUtils.getAllowance(
        params.sourceAddress,
        config.etherlink.htlcAddress
      )

      console.log(`Current allowance: ${allowance.toString()}`)

      if (allowance < params.amount) {
        const approveTxHash = await tokenUtils.approveTokens(params.amount)
        console.log(`✅ Tokens approved! Transaction: ${approveTxHash}`)
      } else {
        console.log(`✅ Allowance already sufficient. No approval needed.`)
      }
    } catch (error) {
      console.error("❌ Error approving tokens:", error)
      return
    }

    // Step 3: Initiate the swap on Etherlink
    console.log("\n🚀 Step 3: Initiating swap on Etherlink...")
    let txHash
    try {
      txHash = await resolver.initiateSwap(params)
      console.log(`✅ Swap initiated! Transaction: ${txHash}`)
    } catch (error) {
      console.error("❌ Error initiating swap:", error)
      return
    }

    // Step 4: Check swap status
    console.log("\n🔍 Step 4: Checking swap status...")
    let swapInfo
    try {
      console.log(`Waiting for transaction confirmation...`)
      // Wait a bit for transaction to be mined (in a real app, you'd poll until confirmed)
      await new Promise((resolve) => setTimeout(resolve, 5000))

      // Calculate lock contract ID
      const lockContractId = resolver.calculateLockContractId(params)
      swapInfo = await resolver.getSwapDetails(lockContractId)
      console.log(
        "Swap Info:",
        JSON.stringify(
          swapInfo,
          (_, v) => (typeof v === "bigint" ? v.toString() : v),
          2
        )
      )
    } catch (error) {
      console.error("❌ Error getting swap info:", error)
      // Continue anyway as the transaction might still be pending
    }

    // Step 5: Save the secret locally
    console.log("\n💾 Step 5: Saving secret locally...")
    // Generate the lock contract ID for reference
    const lockContractId = resolver.calculateLockContractId(params)
    const secretFile = `./secret-${params.swapId.slice(0, 10)}.json`
    try {
      fs.writeFileSync(
        secretFile,
        JSON.stringify(
          {
            swapId: params.swapId,
            secret: secretHex,
            secretHash: secretHashHex,
            lockContractId,
            nearSwapParams: {
              swap_id: params.swapId.replace("0x", ""), // Remove 0x prefix for NEAR
              receiver_id: crossChainInfo.nearAccountId,
              amount: params.amount.toString(),
              hashlock: secretHashHex.replace("0x", ""), // Remove 0x prefix for NEAR
              timelock: params.expiry.toString(),
            },
          },
          null,
          2
        )
      )
      console.log(`Secret info saved to ${secretFile}`)
    } catch (error) {
      console.error(`Could not save secret file:`, error)
    }

    // Step 6: Print NEAR contract call instructions
    console.log("\n📝 Step 6: NEAR Contract Call Instructions:")
    console.log(`Call ${config.near.htlcContract}.create_swap with:`)
    const nearSwapParams = {
      swap_id: params.swapId.replace("0x", ""), // Remove 0x prefix for NEAR
      receiver_id: crossChainInfo.nearAccountId,
      amount: params.amount.toString(),
      hashlock: secretHashHex.replace("0x", ""), // Remove 0x prefix for NEAR
      timelock: params.expiry.toString(),
    }
    console.log(JSON.stringify(nearSwapParams, null, 2))
    console.log(`\nNEAR CLI command:`)
    console.log(
      `near call ${config.near.htlcContract} create_swap '{"swap_id":"${params.swapId.replace("0x", "")}","receiver_id":"${crossChainInfo.nearAccountId}","amount":"${params.amount.toString()}","hashlock":"${secretHashHex.replace("0x", "")}","timelock":"${params.expiry.toString()}"}' --accountId YOUR_ACCOUNT_ID --gas 300000000000000`
    )

    // Step 7: Instructions for claiming on NEAR
    console.log(
      "\n🔓 Step 7: Instructions for revealing secret and claiming on NEAR:"
    )
    console.log(`NEAR CLI command to claim:`)
    console.log(
      `near call ${config.near.htlcContract} claim '{"swap_id":"${params.swapId.replace("0x", "")}","preimage":"${secretHex.replace("0x", "")}"}' --accountId ${crossChainInfo.nearAccountId} --gas 300000000000000`
    )

    // Step 8: Complete or refund based on scenario
    console.log("\n🔚 Step 8: Instructions for swap completion or refund...")
    console.log(
      "To complete the swap on Etherlink once secret is revealed on NEAR:"
    )
    console.log(`NEAR will reveal secret: ${secretHex}`)
    console.log(`Call resolver.completeSwap with:`)
    console.log(
      JSON.stringify(
        {
          sourceChain: "NEAR",
          sourceAddress: crossChainInfo.nearAccountId,
          destinationAddress: account.address,
          amount: params.amount.toString(),
          preimage: secretHex,
        },
        null,
        2
      )
    )

    console.log("\nTo refund after timelock expires:")
    console.log(`Call resolver.refund("${lockContractId}")`)
    // Using the same lockContractId from earlier

    // Summary
    console.log("\n🎉 Cross-Chain Swap Test Completed!")
    console.log("--------------------------------------")
    console.log(
      "Follow the NEAR instructions above to complete the cross-chain swap."
    )
  } catch (error) {
    console.error("❌ Error during cross-chain swap test:", error)
  }
}

// Run the test
runEtherlinkToNearTest().catch(console.error)
