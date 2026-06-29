import { Database } from 'better-sqlite3';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import type { CacheEntry, CacheStats } from '../core/types.js';
import type { CacheManager, LocalCacheOptions } from '../core/cacheManager.js';
import { nowMs } from '../core/util.js';

export class SqliteCacheManager implements CacheManager {
  private db: Database;
  private maxEntries: number;

  constructor(dbPath: string, options: LocalCacheOptions) {
    const dir = dbPath.includes('/') ? dbPath.slice(0, dbPath.lastIndexOf('/')) : '.';
    if (dir && dir !== ':memory:') mkdirSync(dir, { recursive: true });
    this.db = new Database(dbPath);
    this.maxEntries = options.maxEntries;
    this.init();
  }

  private init(): void {
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS cache_entries (
        hash TEXT PRIMARY KEY,
        layer_command TEXT NOT NULL,
        context_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER NOT NULL,
        size_bytes INTEGER NOT NULL
      );
    `);
  }

  async get(hash: string): Promise<CacheEntry | null> {
    const row = this.db.prepare('SELECT * FROM cache_entries WHERE hash = ?').get(hash) as any;
    if (!row) return null;
    return {
      hash: row.hash,
      layerCommand: row.layer_command,
      contextHash: row.context_hash,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      sizeBytes: row.size_bytes
    };
  }

  async set(hash: string, entry: Omit<CacheEntry, 'createdAt' | 'lastUsedAt'>): Promise<void> {
    const now = nowMs();
    this.db.prepare(
      `INSERT OR REPLACE INTO cache_entries (hash, layer_command, context_hash, created_at, last_used_at, size_bytes)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(hash, entry.layerCommand, entry.contextHash, now, now, entry.sizeBytes);
    this.evict();
  }

  async has(hash: string): Promise<boolean> {
    const row = this.db.prepare('SELECT 1 FROM cache_entries WHERE hash = ?').get(hash);
    return !!row;
  }

  async delete(hash: string): Promise<void> {
    this.db.prepare('DELETE FROM cache_entries WHERE hash = ?').run(hash);
  }

  async clear(): Promise<void> {
    this.db.prepare('DELETE FROM cache_entries').run();
  }

  async stats(): Promise<CacheStats> {
    const row = this.db.prepare(
      `SELECT COUNT(*) AS total, COALESCE(SUM(size_bytes),0) AS size FROM cache_entries`
    ).get() as any;
    const hitsRow = this.db.prepare(
      `SELECT COALESCE(SUM(CASE WHEN last_used_at > created_at THEN 1 ELSE 0 END),0) AS hits,
              COUNT(*) AS total
       FROM cache_entries`
    ).get() as any;
    const hitRate = hitsRow.total > 0 ? hitsRow.hits / hitsRow.total : 0;
    return {
      totalEntries: row.total || 0,
      totalSizeBytes: row.size || 0,
      hitRate
    };
  }

  async touch(hash: string): Promise<void> {
    this.db.prepare('UPDATE cache_entries SET last_used_at = ? WHERE hash = ?').run(nowMs(), hash);
  }

  async close(): Promise<void> {
    this.db.close();
  }

  private evict(): void {
    const count = (this.db.prepare('SELECT COUNT(*) AS c FROM cache_entries').get() as any).c;
    if (count <= this.maxEntries) return;
    const toRemove = count - this.maxEntries;
    this.db.prepare(
      'DELETE FROM cache_entries WHERE hash IN (SELECT hash FROM cache_entries ORDER BY last_used_at ASC LIMIT ?)'
    ).run(toRemove);
  }
}