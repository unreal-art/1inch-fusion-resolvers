#!/usr/bin/env bun

/**
 * NEAR → Etherlink Cross-Chain Swap Demo
 * ======================================
 * This script demonstrates a cross-chain swap from NEAR to Etherlink using HTLCs.
 * It uses the NearResolver to initiate swaps on NEAR and the CrossChainResolver
 * to claim tokens on Etherlink.
 */

import * as crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import 'dotenv/config';
import { toHex, parseEther } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { NearResolver } from './near-resolver';
import { CrossChainResolver } from './resolver';
import { config } from './config';
import type { ResolverParams } from './types';

// Load deployment info if available
let deploymentInfo: any = null;
try {
  const deploymentInfoPath = path.join(__dirname, 'deployment-info.json');
  if (fs.existsSync(deploymentInfoPath)) {
    deploymentInfo = JSON.parse(fs.readFileSync(deploymentInfoPath, 'utf8'));
    console.log('📄 Loaded deployment info:', deploymentInfo);
    
    // Update config with deployment addresses
    config.etherlink.tokenAddress = deploymentInfo?.unrealToken || config.etherlink.tokenAddress;
    config.etherlink.htlcAddress = deploymentInfo?.unrealHTLC || config.etherlink.htlcAddress;
    config.near.htlcContract = deploymentInfo?.nearHtlc || config.near.htlcContract;
    config.near.tokenContract = deploymentInfo?.nearToken || config.near.tokenContract;
  }
} catch (err) {
  console.warn('⚠️ Could not load deployment info:', err);
}

// Get private keys from environment
const ethPrivateKey = process.env.PRIVATE_KEY;
const nearPrivateKey = process.env.NEAR_PRIVATE_KEY;

if (!ethPrivateKey) {
  console.error('❌ Missing PRIVATE_KEY environment variable for Etherlink wallet');
  process.exit(1);
}

// Get NEAR account ID from environment or use default
const nearAccountId = process.env.NEAR_ACCOUNT_ID || 'unrealai.testnet';

/**
 * Helper function to generate a random secret
 */
const generateSecret = (): string => {
  return toHex(crypto.randomBytes(32));
};

/**
 * Helper function to calculate the SHA-256 hash of a secret
 */
const calculateSecretHash = (secret: string): string => {
  return toHex(crypto.createHash('sha256').update(Buffer.from(secret.slice(2), 'hex')).digest());
};

/**
 * Main function to execute NEAR → Etherlink swap
 */
async function nearToEtherlinkSwap() {
  console.log('🌉 NEAR → Etherlink Cross-Chain Swap Demo');
  console.log('=========================================');

  // Initialize resolvers
  const nearResolver = new NearResolver(
    config.near,
    nearAccountId,
    nearPrivateKey
  );

  const etherlinkResolver = new CrossChainResolver(
    {
      rpcUrl: config.etherlink.rpcUrl,
      htlcAddress: config.etherlink.htlcAddress,
      chainId: config.etherlink.chainId
    },
    ethPrivateKey as string
  );

  // Get Etherlink wallet address from private key
  const account = privateKeyToAccount(ethPrivateKey as `0x${string}`);

  // Generate a random secret and its hash for the atomic swap
  const secret = generateSecret();
  const secretHash = calculateSecretHash(secret);
  
  console.log(`🔑 Generated secret: ${secret}`);
  console.log(`📝 Secret hash: ${secretHash}`);

  // Prepare swap parameters
  const now = Math.floor(Date.now() / 1000);
  const params: ResolverParams = {
    swapId: toHex(crypto.randomBytes(32)),
    sourceChain: 'NEAR',
    sourceAddress: nearAccountId,
    destinationChain: 'Etherlink',
    destinationAddress: account.address,
    targetAddressOnDestination: account.address,
    amount: parseEther('0.01'), // Small test amount
    secretHash: secretHash,
    expiry: BigInt(now + 3600), // 1 hour from now
  };

  console.log('\n📋 Swap Parameters:');
  console.log(
    JSON.stringify(
      params,
      (_, v) => (typeof v === 'bigint' ? v.toString() : v),
      2
    )
  );

  try {
    if (nearPrivateKey) {
      // If we have a NEAR private key, we can automate the NEAR side too
      console.log('\n💰 Step 1: Initiating swap on NEAR...');
      try {
        const txHash = await nearResolver.initiateSwap(params);
        console.log(`✅ Swap initiated on NEAR! Transaction hash: ${txHash}`);
        
        console.log('\n🔍 Step 2: Getting swap details from NEAR...');
        try {
          // Wait a bit for transaction confirmation
          await new Promise(resolve => setTimeout(resolve, 2000));
          const swapInfo = await nearResolver.getSwapDetails(params.swapId);
          console.log('Swap info:', swapInfo);
        } catch (error) {
          console.error('⚠️ Could not get swap details:', error);
          // Continue anyway as the transaction might still be pending
        }
      } catch (error) {
        console.error('❌ Failed to initiate swap on NEAR:', error);
        console.log('\n⚠️ Falling back to manual NEAR instructions...');
      }
    } else {
      console.log('\n⚠️ No NEAR private key provided, showing manual instructions...');
    }

    // Save the secret and parameters locally
    const secretFile = `./near-secret-${params.swapId.slice(0, 10)}.json`;
    try {
      fs.writeFileSync(
        secretFile,
        JSON.stringify(
          {
            swapId: params.swapId,
            secret,
            secretHash,
            params: {
              swap_id: params.swapId.replace('0x', ''),
              receiver_id: params.targetAddressOnDestination,
              amount: params.amount.toString(),
              hashlock: secretHash.replace('0x', ''),
              timelock: params.expiry.toString(),
            },
          },
          null,
          2
        )
      );
      console.log(`💾 Secret info saved to ${secretFile}`);
    } catch (error) {
      console.error('Could not save secret file:', error);
    }

    // Print instructions for NEAR swap creation
    console.log('\n📝 Manual NEAR Instructions:');
    console.log('If the NEAR transaction did not go through automatically, run:');
    console.log(`near call ${config.near.htlcContract} create_swap '{"swap_id":"${params.swapId.replace('0x', '')}","receiver_id":"${params.targetAddressOnDestination}","amount":"${params.amount.toString()}","hashlock":"${secretHash.replace('0x', '')}","timelock":"${params.expiry.toString()}"}' --accountId ${nearAccountId} --gas 300000000000000`);

    // Step 3: Instructions for claiming on Etherlink
    console.log('\n🔓 Step 3: Claiming tokens on Etherlink');
    console.log('Once the NEAR side is confirmed, reveal the secret to claim tokens on Etherlink:');
    
    try {
      // Check if we can complete the swap automatically
      console.log('Attempting to complete the swap on Etherlink...');
      const tx = await etherlinkResolver.completeSwap(
        'NEAR',
        nearAccountId,
        account.address,
        params.amount,
        secret
      );
      console.log(`✅ Swap completed on Etherlink! Transaction hash: ${tx}`);
    } catch (error) {
      console.error('❌ Could not auto-complete swap:', error);
      console.log('\nTo complete the swap manually, call the etherlinkResolver.completeSwap method with:');
      console.log(JSON.stringify({
        sourceChain: 'NEAR',
        sourceAddress: nearAccountId,
        destinationAddress: account.address,
        amount: params.amount.toString(),
        preimage: secret,
      }, null, 2));
    }

    console.log('\n🎉 Cross-Chain Swap Demo Completed!');
    console.log('==================================');

  } catch (error) {
    console.error('❌ Error during cross-chain swap demo:', error);
  }
}

// Run the demo
nearToEtherlinkSwap().catch(console.error);
