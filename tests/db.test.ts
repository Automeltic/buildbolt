import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BuildBoltDb } from '../src/db/buildBoltDb.js';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import type { Build, Layer } from '../src/core/types.js';

describe('BuildBoltDb', () => {
  let db: BuildBoltDb;
  let dbPath: string;

  beforeEach(() => {
    dbPath = join(tmpdir(), `bb-db-${randomUUID()}.sqlite`);
    db = new BuildBoltDb(dbPath);
  });

  afterEach(() => {
    db.close();
    rmSync(dbPath, { force: true });
  });

  it('inserts and retrieves a build', () => {
    const build: Build = {
      id: randomUUID(),
      projectPath: '/tmp/proj',
      dockerfilePath: '/tmp/proj/Dockerfile',
      status: 'pending',
      startedAt: Date.now(),
      cacheHits: 0,
      cacheMisses: 0,
      createdAt: Date.now()
    };
    db.insertBuild(build);
    const got = db.getBuild(build.id);
    expect(got).not.toBeNull();
    expect(got!.id).toBe(build.id);
    expect(got!.projectPath).toBe('/tmp/proj');
  });

  it('updates build status and counters', () => {
    const build: Build = {
      id: randomUUID(),
      projectPath: '/p',
      dockerfilePath: '/p/Dockerfile',
      status: 'running',
      startedAt: Date.now(),
      cacheHits: 0,
      cacheMisses: 0,
      createdAt: Date.now()
    };
    db.insertBuild(build);
    db.updateBuild({ id: build.id, status: 'success', cacheHits: 3, cacheMisses: 1, totalDurationMs: 1234, finishedAt: Date.now() });
    const got = db.getBuild(build.id);
    expect(got!.status).toBe('success');
    expect(got!.cacheHits).toBe(3);
    expect(got!.totalDurationMs).toBe(1234);
  });

  it('inserts and lists layers by build', () => {
    const buildId = randomUUID();
    db.insertBuild({
      id: buildId,
      projectPath: '/p',
      dockerfilePath: '/p/Dockerfile',
      status: 'running',
      startedAt: Date.now(),
      cacheHits: 0,
      cacheMisses: 0,
      createdAt: Date.now()
    });
    const layers: Layer[] = [
      { id: randomUUID(), buildId, stageName: 's', layerIndex: 0, command: 'FROM alpine', hash: 'h0', status: 'built', durationMs: 10 },
      { id: randomUUID(), buildId, stageName: 's', layerIndex: 1, command: 'RUN echo hi', hash: 'h1', status: 'cached', durationMs: 0 }
    ];
    for (const l of layers) db.insertLayer(l);
    const got = db.listLayers(buildId);
    expect(got).toHaveLength(2);
    expect(got[0].layerIndex).toBe(0);
    expect(got[1].status).toBe('cached');
  });

  it('saves and retrieves config', () => {
    db.saveConfig('/proj', { watchPaths: ['src'], ignorePatterns: ['dist'], cacheBackend: 'local' });
    const cfg = db.getConfig('/proj');
    expect(cfg).not.toBeNull();
    expect(cfg!.watchPaths).toEqual(['src']);
    expect(cfg!.ignorePatterns).toEqual(['dist']);
    expect(cfg!.cacheBackend).toBe('local');
  });

  it('lists recent builds ordered by startedAt desc', () => {
    for (let i = 0; i < 3; i++) {
      db.insertBuild({
        id: `b-${i}`,
        projectPath: '/p',
        dockerfilePath: '/p/Dockerfile',
        status: 'success',
        startedAt: 1000 + i,
        cacheHits: 0,
        cacheMisses: 0,
        createdAt: 1000 + i
      });
    }
    const builds = db.listBuilds(10);
    expect(builds).toHaveLength(3);
    expect(builds[0].id).toBe('b-2');
    expect(builds[2].id).toBe('b-0');
  });
});