// Configuration for cross-chain integration
import 'dotenv/config';

// Default configuration
// Import deployment info
import * as deploymentInfo from './deployment-info.json';

export const config = {
  etherlink: {
    // Using Etherlink testnet RPC URL
    rpcUrl: process.env.ETHERLINK_RPC_URL || 'https://rpc.ankr.com/etherlink_testnet',
    htlcAddress: deploymentInfo.unrealHTLC,
    tokenAddress: deploymentInfo.unrealToken,
    bridgeAddress: deploymentInfo.unrealBridge,
    chainId: deploymentInfo.chainId
  },
  near: {
    networkId: 'testnet',
    nodeUrl: 'https://rpc.testnet.near.org',
    htlcContract: deploymentInfo.nearHtlc,
    tokenContract: deploymentInfo.nearToken
  }
};
