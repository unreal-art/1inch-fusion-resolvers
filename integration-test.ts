import fs from "node:fs"
import path from "node:path"
import { CrossChainResolver } from "./resolver"
import type { ResolverParams, SwapStatus } from "./types"
import { keccak256, toHex, createWalletClient, http, parseEther } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { etherlinkTestnet } from "viem/chains"
// Import NEAR packages if they're installed
// import * as nearAPI from 'near-api-js';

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
  return toHex(crypto.getRandomValues(new Uint8Array(32)))
}

const calculateSecretHash = (secret: string): string => {
  return keccak256(toHex(Buffer.from(secret.slice(2), "hex")))
}

// Configuration
const config = {
  etherlink: {
    rpcUrl: "https://node.ghostnet.etherlink.com",
    htlcAddress:
      deploymentInfo?.unrealHTLC ||
      "0x9B598B2885a32BEF748F4aB361B131e72af7F003",
    tokenAddress:
      deploymentInfo?.unrealToken ||
      "0xd1fb2a15545032a8170370d7ec47c0fc69a00eed",
    bridgeAddress:
      deploymentInfo?.unrealBridge ||
      "0x0b7b2bCA0d75e56C475BB0AE5a66884E4606B6e2",
    chainId: deploymentInfo?.chainId || 128123, // Etherlink testnet chainId
  },
  near: {
    networkId: "testnet",
    nodeUrl: "https://rpc.testnet.near.org",
    htlcContract: deploymentInfo?.nearHtlc || "htlc.unrealai.testnet",
    tokenContract: deploymentInfo?.nearToken || "token.unrealai.testnet",
  },
  privateKey: process.env.PRIVATE_KEY,
  nearAccountId: process.env.NEAR_ACCOUNT_ID || "unrealai.testnet",
}

// Validate configuration
if (!config.privateKey) {
  throw new Error("PRIVATE_KEY environment variable must be set!")
}

async function runEtherlinkToNearTest() {
  console.log("🌉 Testing Etherlink → NEAR Cross-Chain Swap")
  console.log("---------------------------------------")

  // Create resolver
  const resolver = new CrossChainResolver(config.etherlink, config.privateKey)

  // Connect to Etherlink
  const account = privateKeyToAccount(config.privateKey as `0x${string}`)
  const wallet = createWalletClient({
    account,
    chain: {
      ...etherlinkTestnet,
      id: config.etherlink.chainId,
    },
    transport: http(config.etherlink.rpcUrl),
  })

  // Generate a secret and hash for the atomic swap
  const secret = generateSecret()
  const secretHash = calculateSecretHash(secret)

  console.log(`🔑 Generated secret: ${secret}`)
  console.log(`📝 Secret hash: ${secretHash}`)

  // Prepare swap parameters
  const now = Math.floor(Date.now() / 1000)
  const params: ResolverParams = {
    swapId: toHex(crypto.getRandomValues(new Uint8Array(32))),
    sourceChain: "Etherlink",
    sourceAddress: account.address,
    destinationChain: "NEAR",
    destinationAddress: config.nearAccountId,
    amount: parseEther("0.01"), // Small test amount
    secretHash,
    expiry: BigInt(now + 3600), // 1 hour from now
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
    // Step 1: Approve token spend for the swap
    console.log("\n💸 Step 1: Approving tokens for the swap...")
    const approveTxHash = await resolver.approveTokens(params.amount)
    console.log(`✅ Tokens approved! Transaction: ${approveTxHash}`)

    // Step 2: Initiate the swap on Etherlink
    console.log("\n🚀 Step 2: Initiating swap on Etherlink...")
    const txHash = await resolver.initiateSwap(params)
    console.log(`✅ Swap initiated! Transaction: ${txHash}`)

    // Step 3: Check swap status
    console.log("\n🔍 Step 3: Checking swap status...")
    const swapInfo = await resolver.getSwapInfo(params.swapId)
    console.log("Swap Info:", swapInfo)

    // Step 4: Save the secret for later use
    console.log("\n💾 Step 4: Saving secret for later use...")
    await resolver.saveSecret(params.swapId, secret)
    console.log("Secret saved!")

    // Step 5: Simulate NEAR side operations
    console.log("\n🔄 Step 5: Simulating NEAR operations...")
    console.log("In a real scenario, the relayer would:")
    console.log(" - Monitor for SwapInitiated event on Etherlink")
    console.log(" - Create a corresponding swap on NEAR")
    console.log(
      " - Wait for the recipient to claim tokens on NEAR by revealing the secret"
    )
    console.log(" - Use the revealed secret to complete the swap on Etherlink")

    // Print instructions for completing on NEAR
    console.log("\n📝 NEAR Contract Call Instructions:")
    console.log(`1. Call ${config.near.htlcContract}.create_swap with:`)
    console.log(
      JSON.stringify(
        {
          swap_id: params.swapId,
          receiver_id: params.destinationAddress,
          amount: params.amount.toString(),
          hashlock: secretHash,
          timelock: params.expiry.toString(),
        },
        null,
        2
      )
    )

    console.log(
      `\n2. To claim tokens on NEAR, call ${config.near.htlcContract}.claim_swap with:`
    )
    console.log(
      JSON.stringify(
        {
          swap_id: params.swapId,
          secret: secret,
        },
        null,
        2
      )
    )

    // Step 6: Complete or refund based on scenario
    console.log("\n🔚 Step 6: Simulating swap completion or refund...")
    console.log(
      "To complete the swap on Etherlink once secret is revealed on NEAR:"
    )
    console.log(`resolver.completeSwap("${params.swapId}", "${secret}")`)

    console.log("\nTo refund after timelock expires:")
    console.log(`resolver.refundSwap("${params.swapId}")`)
  } catch (error) {
    console.error("❌ Error during cross-chain swap test:", error)
  }

  console.log("\n🎉 Integration test completed!")
}

// Run the test
runEtherlinkToNearTest().catch(console.error)
