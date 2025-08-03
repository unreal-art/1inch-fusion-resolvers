#!/usr/bin/env bun

import * as crypto from 'crypto';
import { toHex } from 'viem';
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { privateKeyToAccount } from 'viem/accounts';
import { CrossChainResolver } from './resolver';
import { TokenUtils } from './token-utils';
import type { ResolverParams } from './types';
import { config } from './config';

// Helper functions
const generateSecret = (): string => {
  return toHex(crypto.randomBytes(32));
}

const calculateSecretHash = (secret: string): string => {
  return toHex(crypto.createHash('sha256').update(Buffer.from(secret.slice(2), 'hex')).digest());
}

// Load deployment info if available
let deploymentInfo;
try {
  const deploymentInfoPath = path.join(__dirname, "deployment-info.json");
  if (fs.existsSync(deploymentInfoPath)) {
    deploymentInfo = JSON.parse(fs.readFileSync(deploymentInfoPath, "utf8"));
    console.log("📄 Loaded deployment info:", deploymentInfo);
  } else {
    console.warn("⚠️ Could not find deployment-info.json");
    deploymentInfo = {};
  }
} catch (err) {
  console.warn("⚠️ Could not load deployment info:", err);
  deploymentInfo = {};
}

// Update config with deployment addresses
config.etherlink.tokenAddress = deploymentInfo?.unrealToken || "";
config.etherlink.htlcAddress = deploymentInfo?.unrealHTLC || "";
config.etherlink.bridgeAddress = deploymentInfo?.unrealBridge || "";
config.etherlink.chainId = deploymentInfo?.chainId || config.etherlink.chainId;
config.near.htlcContract = deploymentInfo?.nearHtlc || "";
config.near.tokenContract = deploymentInfo?.nearToken || "";

// Get private key from environment
const privateKey = process.env.PRIVATE_KEY;
if (!privateKey) {
  console.error('Missing PRIVATE_KEY environment variable');
  process.exit(1);
}

// Get near account ID from environment or use default
const nearAccountId = process.env.NEAR_ACCOUNT_ID || "unrealai.testnet";

// Initialize resolver
const resolver = new CrossChainResolver(
  config.etherlink,
  privateKey
);

// Initialize token utils
const tokenUtils = new TokenUtils(
  config.etherlink,
  config.etherlink.tokenAddress,
  privateKey
);

/**
 * Run the demo
 */
async function runDemo() {
  console.log('🌉 1inch Fusion Cross-Chain Swap Demo');
  console.log('--------------------------------------');

  // Generate a random secret and its hash
  const secret = generateSecret();
  const secretHash = calculateSecretHash(secret);
  
  // Save the hex versions for display and usage
  const secretHex = secret;
  const secretHashHex = secretHash;

  console.log(`🔑 Generated secret: ${secret}`);
  console.log(`📝 Secret hash: ${secretHash}`);

  // Prepare swap parameters
  const now = Math.floor(Date.now() / 1000);

  // This is a placeholder EVM address that represents the NEAR recipient on Etherlink
  // In a real implementation, you might use a bridge contract address or an encoded form
  const placeholderEvmAddress = "0x0000000000000000000000000000000000000001";

  // Extract the actual source address from the private key
  const account = privateKeyToAccount(privateKey as `0x${string}`);
  const sourceAddress = account.address;
  
  const params: ResolverParams = {
    swapId: toHex(crypto.randomBytes(32)),
    sourceChain: "Etherlink",
    sourceAddress: sourceAddress, // Use the actual address derived from privateKey
    destinationChain: "NEAR",
    destinationAddress: placeholderEvmAddress,
    amount: BigInt("1000000000000000000"), // 1 token with 18 decimals
    secretHash: secretHashHex,
    expiry: BigInt(now + 3600), // 1 hour from now
  };

  // Store NEAR account separately for cross-chain operations
  const crossChainInfo = {
    nearAccountId,
    nearContract: config.near.htlcContract
  };

  // Log parameters
  console.log('\n📋 Swap Parameters:');
  console.log(
    JSON.stringify(
      params,
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    )
  );

  // Calculate lock contract ID
  const lockContractId = resolver.calculateLockContractId(params);
  console.log(`\n🔒 Lock Contract ID: ${lockContractId}`);

  // Step 1: Check balance
  console.log("\n💰 Step 1: Checking token balance...");
  try {
    const balance = await tokenUtils.getBalance(params.sourceAddress);
    console.log(`Token balance: ${balance.toString()} (${Number(balance) / 1e18} tokens)`);

    if (balance < params.amount) {
      console.error(`❌ Insufficient token balance. Need ${params.amount.toString()} but have ${balance.toString()}`);
      return;
    }
  } catch (error) {
    console.error(`❌ Error checking balance:`, error);
    return;
  }

  // Step 2: Approve tokens for the swap
  console.log("\n💸 Step 2: Approving tokens for the swap...");
  try {
    // Check allowance first
    const allowance = await tokenUtils.getAllowance(
      params.sourceAddress,
      config.etherlink.htlcAddress
    );

    console.log(`Current allowance: ${allowance.toString()}`);

    if (allowance < params.amount) {
      const approveTxHash = await tokenUtils.approveTokens(params.amount);
      console.log(`✅ Tokens approved! Transaction: ${approveTxHash}`);
    } else {
      console.log(`✅ Allowance already sufficient. No approval needed.`);
    }
  } catch (error) {
    console.error(`❌ Error approving tokens:`, error);
    return;
  }

  // Step 3: Initiate the swap on Etherlink
  console.log("\n🚀 Step 3: Initiating swap on Etherlink...");
  let txHash;
  try {
    txHash = await resolver.initiateSwap(params);
    console.log(`✅ Swap initiated! Transaction: ${txHash}`);
  } catch (error) {
    console.error(`❌ Error initiating swap:`, error);
    return;
  }

  // Step 4: Check swap status
  console.log("\n🔍 Step 4: Checking swap status...");
  let swapInfo;
  try {
    console.log(`Waiting for transaction confirmation...`);
    // Wait a bit for transaction to be mined (in a real app, you'd poll until confirmed)
    await new Promise(resolve => setTimeout(resolve, 5000));

    swapInfo = await resolver.getSwapDetails(lockContractId);
    console.log("Swap Info:", JSON.stringify(
      swapInfo,
      (_, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    ));
  } catch (error) {
    console.error(`❌ Error getting swap info:`, error);
    // Continue anyway as the transaction might still be pending
  }

  // Step 5: Print NEAR contract call instructions
  console.log("\n📝 Step 5: NEAR Contract Call Instructions:");
  console.log(`Call ${config.near.htlcContract}.create_swap with:`);
  const nearSwapParams = {
    swap_id: params.swapId.replace('0x', ''), // Remove 0x prefix for NEAR
    receiver_id: crossChainInfo.nearAccountId,
    amount: params.amount.toString(),
    hashlock: secretHashHex.replace('0x', ''), // Remove 0x prefix for NEAR
    timelock: params.expiry.toString()
  };
  console.log(JSON.stringify(nearSwapParams, null, 2));
  console.log(`\nNEAR CLI command:`);
  console.log(`near call ${config.near.htlcContract} create_swap '{"swap_id":"${params.swapId.replace('0x', '')}","receiver_id":"${crossChainInfo.nearAccountId}","amount":"${params.amount.toString()}","hashlock":"${secretHash.replace('0x', '')}","timelock":"${params.expiry.toString()}"}' --accountId YOUR_ACCOUNT_ID --gas 300000000000000`);

  // Step 6: Instructions for claiming on NEAR
  console.log("\n🔓 Step 6: Instructions for revealing secret and claiming on NEAR:");
  console.log(`NEAR CLI command to claim (using withdraw method):`);
  console.log(`near call ${config.near.htlcContract} withdraw '{"lock_contract_id":"${params.swapId.replace('0x', '')}","preimage":"${secretHex.replace('0x', '')}"}' --accountId ${crossChainInfo.nearAccountId} --gas 300000000000000`);

  // Save the secret locally for convenience
  const secretFile = `./secret-${params.swapId.slice(0, 10)}.json`;
  try {
    fs.writeFileSync(secretFile, JSON.stringify({
      swapId: params.swapId,
      secret: secretHex,
      secretHash: secretHashHex,
      lockContractId,
      nearSwapParams
    }, null, 2));
    console.log(`\n💾 Secret info saved to ${secretFile}`);
  } catch (error) {
    console.error(`Could not save secret file:`, error);
  }

  // Summary
  console.log("\n🎉 Cross-Chain Swap Initiated!");
  console.log("--------------------------------------");
  console.log(
    "Follow the NEAR instructions above to complete the cross-chain swap."
  );
}

// Run the demo
runDemo().catch(console.error);
