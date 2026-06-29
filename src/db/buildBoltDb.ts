import { Database } from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import type { Build, Layer } from '../core/types.js';

export interface BuildRecord {
  id: string;
  projectPath: string;
  dockerfilePath: string;
  status: string;
  startedAt: number;
  finishedAt: number | null;
  totalDurationMs: number | null;
  cacheHits: number;
  cacheMisses: number;
  errorMessage: string | null;
  createdAt: number;
}

export interface LayerRecord {
  id: string;
  buildId: string;
  stageName: string;
  layerIndex: number;
  command: string;
  hash: string;
  status: string;
  durationMs: number | null;
  error: string | null;
  output: string | null;
  startedAt: number | null;
  finishedAt: number | null;
}

export class BuildBoltDb {
  private db: Database;

  constructor(dbPath: string) {
    const dir = dbPath.includes('/') ? dbPath.slice(0, dbPath.lastIndexOf('/')) : '.';
    if (dir && dir !== ':memory:') mkdirSync(dir, { recursive: true });
    this.db = new Database(dbPath);
    this.init();
  }

  private init(): void {
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS builds (
        id TEXT PRIMARY KEY,
        project_path TEXT NOT NULL,
        dockerfile_path TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        started_at INTEGER NOT NULL,
        finished_at INTEGER,
        total_duration_ms INTEGER,
        cache_hits INTEGER NOT NULL DEFAULT 0,
        cache_misses INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS layers (
        id TEXT PRIMARY KEY,
        build_id TEXT NOT NULL,
        stage_name TEXT,
        layer_index INTEGER NOT NULL,
        command TEXT NOT NULL,
        hash TEXT NOT NULL,
        status TEXT NOT NULL,
        duration_ms INTEGER,
        error TEXT,
        output TEXT,
        started_at INTEGER,
        finished_at INTEGER,
        FOREIGN KEY (build_id) REFERENCES builds(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS build_configs (
        project_path TEXT PRIMARY KEY,
        watch_paths TEXT,
        ignore_patterns TEXT,
        registry_url TEXT,
        cache_backend TEXT,
        redis_url TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_layers_build ON layers(build_id);
      CREATE INDEX IF NOT EXISTS idx_builds_status ON builds(status);
      CREATE INDEX IF NOT EXISTS idx_builds_started ON builds(started_at);
    `);
  }

  insertBuild(b: Build): void {
    this.db.prepare(
      `INSERT INTO builds (id, project_path, dockerfile_path, status, started_at, finished_at, total_duration_ms, cache_hits, cache_misses, error_message, created_at)
       VALUES (@id, @project_path, @dockerfile_path, @status, @started_at, @finished_at, @total_duration_ms, @cache_hits, @cache_misses, @error_message, @created_at)`
    ).run({
      id: b.id,
      project_path: b.projectPath,
      dockerfile_path: b.dockerfilePath,
      status: b.status,
      started_at: b.startedAt,
      finished_at: b.finishedAt ?? null,
      total_duration_ms: b.totalDurationMs ?? null,
      cache_hits: b.cacheHits,
      cache_misses: b.cacheMisses,
      error_message: b.errorMessage ?? null,
      created_at: b.createdAt
    });
  }

  updateBuild(b: Partial<Build> & { id: string }): void {
    const cur = this.getBuild(b.id);
    if (!cur) return;
    const merged: Build = {
      id: cur.id,
      projectPath: cur.projectPath,
      dockerfilePath: cur.dockerfilePath,
      status: b.status ?? cur.status,
      startedAt: b.startedAt ?? cur.startedAt,
      finishedAt: b.finishedAt ?? cur.finishedAt,
      totalDurationMs: b.totalDurationMs ?? cur.totalDurationMs,
      cacheHits: b.cacheHits ?? cur.cacheHits,
      cacheMisses: b.cacheMisses ?? cur.cacheMisses,
      errorMessage: b.errorMessage ?? cur.errorMessage,
      createdAt: cur.createdAt
    };
    this.db.prepare(
      `UPDATE builds SET status=@status, finished_at=@finished_at, total_duration_ms=@total_duration_ms,
        cache_hits=@cache_hits, cache_misses=@cache_misses, error_message=@error_message WHERE id=@id`
    ).run({
      status: merged.status,
      finished_at: merged.finishedAt ?? null,
      total_duration_ms: merged.totalDurationMs ?? null,
      cache_hits: merged.cacheHits,
      cache_misses: merged.cacheMisses,
      error_message: merged.errorMessage ?? null,
      id: merged.id
    });
  }

  getBuild(id: string): BuildRecord | null {
    const row = this.db.prepare('SELECT * FROM builds WHERE id = ?').get(id) as any;
    return row ? mapBuild(row) : null;
  }

  listBuilds(limit = 20): BuildRecord[] {
    const rows = this.db.prepare('SELECT * FROM builds ORDER BY started_at DESC LIMIT ?').all(limit) as any[];
    return rows.map(mapBuild);
  }

  deleteBuild(id: string): void {
    this.db.prepare('DELETE FROM builds WHERE id = ?').run(id);
  }

  insertLayer(l: Layer): void {
    this.db.prepare(
      `INSERT INTO layers (id, build_id, stage_name, layer_index, command, hash, status, duration_ms, error, output, started_at, finished_at)
       VALUES (@id, @build_id, @stage_name, @layer_index, @command, @hash, @status, @duration_ms, @error, @output, @started_at, @finished_at)`
    ).run({
      id: l.id,
      build_id: l.buildId,
      stage_name: l.stageName,
      layer_index: l.layerIndex,
      command: l.command,
      hash: l.hash,
      status: l.status,
      duration_ms: l.durationMs ?? null,
      error: l.error ?? null,
      output: l.output ?? null,
      started_at: l.startedAt ?? null,
      finished_at: l.finishedAt ?? null
    });
  }

  updateLayer(l: Partial<Layer> & { id: string }): void {
    const cur = this.getLayer(l.id);
    if (!cur) return;
    const merged = { ...cur, ...l } as Layer;
    this.db.prepare(
      `UPDATE layers SET status=@status, duration_ms=@duration_ms, error=@error, output=@output,
        started_at=@started_at, finished_at=@finished_at WHERE id=@id`
    ).run({
      status: merged.status,
      duration_ms: merged.durationMs ?? null,
      error: merged.error ?? null,
      output: merged.output ?? null,
      started_at: merged.startedAt ?? null,
      finished_at: merged.finishedAt ?? null,
      id: merged.id
    });
  }

  getLayer(id: string): LayerRecord | null {
    const row = this.db.prepare('SELECT * FROM layers WHERE id = ?').get(id) as any;
    return row ? mapLayer(row) : null;
  }

  listLayers(buildId: string): LayerRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM layers WHERE build_id = ? ORDER BY layer_index ASC')
      .all(buildId) as any[];
    return rows.map(mapLayer);
  }

  saveConfig(projectPath: string, config: any): void {
    this.db.prepare(
      `INSERT OR REPLACE INTO build_configs (project_path, watch_paths, ignore_patterns, registry_url, cache_backend, redis_url, created_at, updated_at)
       VALUES (@project_path, @watch_paths, @ignore_patterns, @registry_url, @cache_backend, @redis_url, @created_at, @updated_at)`
    ).run({
      project_path: projectPath,
      watch_paths: JSON.stringify(config.watchPaths ?? []),
      ignore_patterns: JSON.stringify(config.ignorePatterns ?? []),
      registry_url: config.registryUrl ?? null,
      cache_backend: config.cacheBackend ?? 'local',
      redis_url: config.redisUrl ?? null,
      created_at: Date.now(),
      updated_at: Date.now()
    });
  }

  getConfig(projectPath: string): any | null {
    const row = this.db.prepare('SELECT * FROM build_configs WHERE project_path = ?').get(projectPath) as any;
    if (!row) return null;
    return {
      projectPath: row.project_path,
      watchPaths: safeParse(row.watch_paths, []),
      ignorePatterns: safeParse(row.ignore_patterns, []),
      registryUrl: row.registry_url ?? undefined,
      cacheBackend: row.cache_backend ?? 'local',
      redisUrl: row.redis_url ?? undefined
    };
  }

  close(): void {
    this.db.close();
  }
}

function mapBuild(r: any): BuildRecord {
  return {
    id: r.id,
    projectPath: r.project_path,
    dockerfilePath: r.dockerfile_path,
    status: r.status,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    totalDurationMs: r.total_duration_ms,
    cacheHits: r.cache_hits,
    cacheMisses: r.cache_misses,
    errorMessage: r.error_message,
    createdAt: r.created_at
  };
}

function mapLayer(r: any): LayerRecord {
  return {
    id: r.id,
    buildId: r.build_id,
    stageName: r.stage_name,
    layerIndex: r.layer_index,
    command: r.command,
    hash: r.hash,
    status: r.status,
    durationMs: r.duration_ms,
    error: r.error,
    output: r.output,
    startedAt: r.started_at,
    finishedAt: r.finished_at
  };
}

function safeParse(s: string, fallback: any): any {
  try {
    return JSON.parse(s);
  } catch {
    return fallback;
  }
}