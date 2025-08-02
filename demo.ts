import fs from "fs"
import path from "path"
import { CrossChainResolver } from "./resolver"
import type { ResolverParams } from "./types"
import { createWalletClient, http, keccak256, toHex } from "viem"
import { etherlinkTestnet } from "viem/chains"
import { privateKeyToAccount } from "viem/accounts"
import dotenv from "dotenv"

dotenv.config()

// Helper functions
const generateSecret = (): string => {
  return toHex(crypto.getRandomValues(new Uint8Array(32)))
}

const calculateSecretHash = (secret: string): string => {
  return keccak256(toHex(Buffer.from(secret, "utf-8")))
}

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

// Etherlink testnet configuration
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
  // IMPORTANT: You must set your private key in an environment variable for security
  privateKey:
    process.env.PRIVATE_KEY ||
    "0x0000000000000000000000000000000000000000000000000000000000000000", // Etherlink private key
  nearAccountId: process.env.NEAR_ACCOUNT_ID || "unrealai.testnet", // NEAR account ID
}

async function runDemo() {
  console.log("🌉 1inch Fusion Cross-Chain Swap Demo")
  console.log("--------------------------------------")

  // Create resolver
  const resolver = new CrossChainResolver(config.etherlink, config.privateKey)

  // Generate a secret and hash for the atomic swap
  const secret = generateSecret()
  const secretHash = calculateSecretHash(secret)

  console.log(`🔑 Generated secret: ${secret}`)
  console.log(`📝 Secret hash: ${secretHash}`)

  const account = privateKeyToAccount(config.privateKey as `0x${string}`)
  const wallet = createWalletClient({
    account,
    chain: etherlinkTestnet,
    transport: http(config.etherlink.rpcUrl),
  })

  // Prepare swap parameters
  const now = Math.floor(Date.now() / 1000)

  // For Etherlink/EVM operations, we need to use valid EVM addresses
  // For NEAR addresses, we'll keep them separate for cross-chain operations
  const nearAccountId = "unrealai.testnet" // The actual NEAR recipient address

  // This is a placeholder EVM address that represents the NEAR recipient on Etherlink
  // In a real implementation, you might use a bridge contract address or a encoded form
  const placeholderEvmAddress = "0x0000000000000000000000000000000000000001"

  const params: ResolverParams = {
    swapId: toHex(crypto.getRandomValues(new Uint8Array(32))),
    sourceChain: "Etherlink",
    sourceAddress: account.address,
    destinationChain: "NEAR",
    destinationAddress: placeholderEvmAddress, // Must be a valid EVM address for Etherlink operations
    amount: 1000000000000000000n, // 1 token with 18 decimals
    secretHash: secretHash,
    expiry: BigInt(now + 3600), // 1 hour from now
  }

  // Store NEAR account separately for cross-chain operations
  const crossChainInfo = {
    nearAccountId,
    ethereumAddress: account.address,
  }

  console.log("\n📋 Swap Parameters:")
  console.log(
    JSON.stringify(
      params,
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    )
  )

  // Calculate lock contract ID
  const lockContractId = resolver.calculateLockContractId(params)
  console.log(`\n🔒 Lock Contract ID: ${lockContractId}`)

  // Simulate initiating a swap
  console.log("\n🚀 Step 1: Initiating swap on Etherlink")
  console.log("(Transaction would be sent here in a real environment)")

  // Simulate monitoring for the event on NEAR
  console.log(
    "\n👀 Step 2: Relayer monitors for SwapInitiated event on Etherlink"
  )
  console.log("Detected new swap!")

  // Simulate creating equivalent swap on NEAR
  console.log("\n🔄 Step 3: Creating corresponding swap on NEAR")
  console.log("(NEAR contract call would happen here)")

  // Simulate recipient revealing secret on NEAR
  console.log("\n🔓 Step 4: Recipient reveals secret on NEAR to claim tokens")
  console.log(`Secret revealed: ${secret}`)

  // Simulate relayer detecting secret reveal
  console.log("\n👂 Step 5: Relayer detects secret reveal on NEAR")
  console.log("Processing revealed secret...")

  // Simulate completing the swap on Etherlink
  console.log("\n✅ Step 6: Completing swap on Etherlink with revealed secret")
  console.log("(CompleteSwap transaction would be sent here)")

  // Summary
  console.log("\n🎉 Cross-Chain Swap Completed Successfully!")
  console.log("--------------------------------------")
  console.log(
    "This demo simulates the flow of a cross-chain swap using 1inch Fusion+"
  )
  console.log(
    "In a real environment, these steps would involve actual blockchain transactions"
  )
}

// Run the demo
runDemo().catch(console.error)
