import type { CacheEntry, CacheStats } from './types.js';

export interface CacheManager {
  get(hash: string): Promise<CacheEntry | null>;
  set(hash: string, entry: Omit<CacheEntry, 'createdAt' | 'lastUsedAt'>): Promise<void>;
  has(hash: string): Promise<boolean>;
  delete(hash: string): Promise<void>;
  clear(): Promise<void>;
  stats(): Promise<CacheStats>;
  touch(hash: string): Promise<void>;
  close(): Promise<void>;
}

export interface LocalCacheOptions {
  maxEntries: number;
}