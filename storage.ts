import fs from 'node:fs/promises';
import path from 'node:path';
import { SwapStatus } from './types';
import type { ResolverParams, SwapSecret, SwapStorage } from './types';

// Custom replacer for JSON.stringify to handle BigInt
const jsonReplacer = (_key: string, value: any): any => {
  return typeof value === 'bigint' ? value.toString() : value;
};

/**
 * File-based storage implementation for the cross-chain resolver
 * This is a simple implementation for the hackathon - in production, use a database
 */
export class FileSwapStorage implements SwapStorage {
  private storagePath: string;
  private swapsFile: string;
  private secretsFile: string;
  
  constructor(storagePath = './.swap-data') {
    this.storagePath = storagePath;
    this.swapsFile = path.join(storagePath, 'swaps.json');
    this.secretsFile = path.join(storagePath, 'secrets.json');
  }
  
  // Initialize storage directory and files
  async init(): Promise<void> {
    try {
      await fs.mkdir(this.storagePath, { recursive: true });
      
      // Create files if they don't exist
      for (const file of [this.swapsFile, this.secretsFile]) {
        try {
          await fs.access(file);
        } catch {
          await fs.writeFile(file, JSON.stringify({}, jsonReplacer, 2));
        }
      }
    } catch (err) {
      console.error('Failed to initialize swap storage:', err);
      throw err;
    }
  }
  
  // Save a new swap to storage
  async saveSwap(params: ResolverParams): Promise<void> {
    try {
      const swaps = await this.readSwaps();
      swaps[params.swapId] = {
        ...params,
        status: SwapStatus.INITIATED,
        createdAt: Date.now()
      };
      await fs.writeFile(this.swapsFile, JSON.stringify(swaps, jsonReplacer, 2));
    } catch (err) {
      console.error('Failed to save swap:', err);
      throw err;
    }
  }
  
  // Get a swap by ID
  async getSwap(swapId: string): Promise<ResolverParams | null> {
    const swaps = await this.readSwaps();
    return swaps[swapId] || null;
  }
  
  // Update the status of a swap
  async updateSwapStatus(swapId: string, status: SwapStatus): Promise<void> {
    try {
      const swaps = await this.readSwaps();
      if (!swaps[swapId]) {
        throw new Error(`Swap with ID ${swapId} not found`);
      }
      
      swaps[swapId].status = status;
      swaps[swapId].updatedAt = Date.now();
      
      await fs.writeFile(this.swapsFile, JSON.stringify(swaps, jsonReplacer, 2));
    } catch (err) {
      console.error('Failed to update swap status:', err);
      throw err;
    }
  }
  
  // Save a revealed secret
  async saveSecret(swapSecret: SwapSecret): Promise<void> {
    try {
      const secrets = await this.readSecrets();
      secrets[swapSecret.swapId] = {
        preimage: swapSecret.preimage,
        revealedAt: Date.now()
      };
      await fs.writeFile(this.secretsFile, JSON.stringify(secrets, jsonReplacer, 2));
      
      // Also update the swap status
      await this.updateSwapStatus(swapSecret.swapId, SwapStatus.COMPLETED);
    } catch (err) {
      console.error('Failed to save secret:', err);
      throw err;
    }
  }
  
  // Get a secret by swap ID
  async getSecret(swapId: string): Promise<string | null> {
    const secrets = await this.readSecrets();
    return secrets[swapId]?.preimage || null;
  }
  
  // List all pending swaps
  async listPendingSwaps(): Promise<ResolverParams[]> {
    const swaps = await this.readSwaps();
    return Object.values(swaps).filter(
      swap => swap.status === SwapStatus.INITIATED || 
              swap.status === SwapStatus.PENDING
    ) as ResolverParams[];
  }
  
  // Private method to read all swaps
  private async readSwaps(): Promise<Record<string, any>> {
    try {
      const data = await fs.readFile(this.swapsFile, 'utf8');
      return JSON.parse(data);
    } catch (err) {
      console.error('Failed to read swaps:', err);
      return {};
    }
  }
  
  // Private method to read all secrets
  private async readSecrets(): Promise<Record<string, any>> {
    try {
      const data = await fs.readFile(this.secretsFile, 'utf8');
      return JSON.parse(data);
    } catch (err) {
      console.error('Failed to read secrets:', err);
      return {};
    }
  }
}
