import type { CacheEntry, CacheStats } from '../core/types.js';
import type { CacheManager, LocalCacheOptions } from '../core/cacheManager.js';
import { nowMs } from '../core/util.js';

interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<string>;
  del(key: string): Promise<number>;
  keys(pattern: string): Promise<string[]>;
  flushdb(): Promise<string>;
  info(section?: string): Promise<string>;
  quit(): Promise<void>;
}

export class RedisCacheManager implements CacheManager {
  private client: RedisLike;
  private static PREFIX = 'buildbolt:layer:';

  constructor(client: RedisLike, _options?: LocalCacheOptions) {
    this.client = client;
  }

  async get(hash: string): Promise<CacheEntry | null> {
    const raw = await this.client.get(RedisCacheManager.PREFIX + hash);
    if (!raw) return null;
    try {
      const obj = JSON.parse(raw);
      return { ...obj, hash } as CacheEntry;
    } catch {
      return null;
    }
  }

  async set(hash: string, entry: Omit<CacheEntry, 'createdAt' | 'lastUsedAt'>): Promise<void> {
    const now = nowMs();
    const value = JSON.stringify({
      layerCommand: entry.layerCommand,
      contextHash: entry.contextHash,
      createdAt: now,
      lastUsedAt: now,
      sizeBytes: entry.sizeBytes
    });
    await this.client.set(RedisCacheManager.PREFIX + hash, value);
  }

  async has(hash: string): Promise<boolean> {
    const v = await this.client.get(RedisCacheManager.PREFIX + hash);
    return v !== null;
  }

  async delete(hash: string): Promise<void> {
    await this.client.del(RedisCacheManager.PREFIX + hash);
  }

  async clear(): Promise<void> {
    const keys = await this.client.keys(RedisCacheManager.PREFIX + '*');
    if (keys.length === 0) return;
    for (const k of keys) await this.client.del(k);
  }

  async stats(): Promise<CacheStats> {
    const keys = await this.client.keys(RedisCacheManager.PREFIX + '*');
    let totalSize = 0;
    for (const k of keys) {
      const v = await this.client.get(k);
      if (v) {
        try {
          const obj = JSON.parse(v);
          totalSize += obj.sizeBytes || 0;
        } catch {
          continue;
        }
      }
    }
    return {
      totalEntries: keys.length,
      totalSizeBytes: totalSize,
      hitRate: 0
    };
  }

  async touch(hash: string): Promise<void> {
    const raw = await this.client.get(RedisCacheManager.PREFIX + hash);
    if (!raw) return;
    const obj = JSON.parse(raw);
    obj.lastUsedAt = nowMs();
    await this.client.set(RedisCacheManager.PREFIX + hash, JSON.stringify(obj));
  }

  async close(): Promise<void> {
    await this.client.quit();
  }
}