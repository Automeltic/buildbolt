import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { SqliteCacheManager } from '../src/db/sqliteCache.js';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';

describe('SqliteCacheManager', () => {
  let cache: SqliteCacheManager;
  let dbPath: string;

  beforeEach(() => {
    dbPath = join(tmpdir(), `bb-cache-${randomUUID()}.sqlite`);
    cache = new SqliteCacheManager(dbPath, { maxEntries: 5 });
  });

  afterEach(() => {
    cache.close();
    rmSync(dbPath, { force: true });
  });

  it('stores and retrieves entries', async () => {
    await cache.set('hash-1', { layerCommand: 'RUN echo hi', contextHash: 'ctx', sizeBytes: 100 });
    const entry = await cache.get('hash-1');
    expect(entry).not.toBeNull();
    expect(entry!.layerCommand).toBe('RUN echo hi');
    expect(await cache.has('hash-1')).toBe(true);
  });

  it('returns null for missing entries', async () => {
    expect(await cache.get('nope')).toBeNull();
    expect(await cache.has('nope')).toBe(false);
  });

  it('deletes entries', async () => {
    await cache.set('hash-2', { layerCommand: 'RUN x', contextHash: 'c', sizeBytes: 0 });
    await cache.delete('hash-2');
    expect(await cache.has('hash-2')).toBe(false);
  });

  it('clears all entries', async () => {
    await cache.set('h1', { layerCommand: 'a', contextHash: 'c', sizeBytes: 0 });
    await cache.set('h2', { layerCommand: 'b', contextHash: 'c', sizeBytes: 0 });
    await cache.clear();
    const stats = await cache.stats();
    expect(stats.totalEntries).toBe(0);
  });

  it('reports stats', async () => {
    await cache.set('h1', { layerCommand: 'a', contextHash: 'c', sizeBytes: 100 });
    await cache.set('h2', { layerCommand: 'b', contextHash: 'c', sizeBytes: 200 });
    const stats = await cache.stats();
    expect(stats.totalEntries).toBe(2);
    expect(stats.totalSizeBytes).toBe(300);
  });

  it('evicts LRU when over max entries', async () => {
    for (let i = 0; i < 7; i++) {
      await cache.set(`h-${i}`, { layerCommand: `c-${i}`, contextHash: 'x', sizeBytes: 0 });
    }
    const stats = await cache.stats();
    expect(stats.totalEntries).toBe(5);
  });

  it('touches updates last used time', async () => {
    await cache.set('h', { layerCommand: 'c', contextHash: 'x', sizeBytes: 0 });
    const before = await cache.get('h');
    await new Promise((r) => setTimeout(r, 10));
    await cache.touch('h');
    const after = await cache.get('h');
    expect(after!.lastUsedAt).toBeGreaterThan(before!.lastUsedAt);
  });
});