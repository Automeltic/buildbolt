import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BuildExecutor } from '../src/core/buildExecutor.js';
import { createEventBus } from '../src/core/eventBus.js';
import { SqliteCacheManager } from '../src/db/sqliteCache.js';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

class MockDocker {
  public events: any[] = [];
  buildImage(_context: any, _opts: any): Promise<any> {
    this.events.push({ type: 'buildImage', opts: _opts });
    const stream = {
      // simulate a single progress event then EOF
      [Symbol.asyncIterator]() {
        return {
          next() { return Promise.resolve({ value: { stream: 'Step 1/1 : FROM alpine\n' }, done: false }); },
          next2() { return Promise.resolve({ done: true }); }
        };
      }
    };
    // We'll mimic followProgress semantics via a stream with on('data')
    const { EventEmitter } = require('node:events');
    const ee = new EventEmitter();
    (ee as any).destroy = () => {};
    setTimeout(() => {
      ee.emit('data', { stream: 'Step 1/1 : FROM alpine\n' });
      ee.emit('end');
    }, 1);
    return Promise.resolve(ee);
  }
  modem = {
    followProgress(stream: any, cb: (err: Error | null, res: any) => void, onProgress: (e: any) => void) {
      stream.on('data', (e: any) => onProgress(e));
      stream.on('end', () => cb(null, []));
      stream.on('error', (err: Error) => cb(err, null));
    }
  };
}

describe('BuildExecutor (mocked docker)', () => {
  let projectDir: string;
  let cache: SqliteCacheManager;
  let cachePath: string;

  beforeEach(() => {
    projectDir = join(tmpdir(), `bb-exec-${randomUUID()}`);
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(join(projectDir, 'Dockerfile'), 'FROM alpine:latest\nRUN echo hello\n');
    writeFileSync(join(projectDir, 'package.json'), '{}');
    cachePath = join(tmpdir(), `bb-exec-cache-${randomUUID()}.sqlite`);
    cache = new SqliteCacheManager(cachePath, { maxEntries: 100 });
  });

  afterEach(() => {
    cache.close();
    rmSync(projectDir, { recursive: true, force: true });
    rmSync(cachePath, { force: true });
  });

  it('executes build, caches layers, second run hits cache', async () => {
    const docker = new MockDocker();
    const eventBus = createEventBus();
    const executor = new BuildExecutor({
      projectPath: projectDir,
      eventBus,
      cache,
      dockerClient: docker as any
    });

    const events: string[] = [];
    eventBus.subscribe('*', (e) => events.push(e.type));

    const r1 = await executor.executeBuild({
      context: projectDir,
      dockerfile: join(projectDir, 'Dockerfile'),
      tag: 'test:latest',
      watch: false,
      json: false,
      noCache: false,
      buildkit: false
    });

    expect(r1.success).toBe(true);
    expect(r1.build.cacheMisses).toBeGreaterThan(0);
    expect(events).toContain('build-start');
    expect(events).toContain('build-end');

    const r2 = await executor.executeBuild({
      context: projectDir,
      dockerfile: join(projectDir, 'Dockerfile'),
      tag: 'test:latest',
      watch: false,
      json: false,
      noCache: false,
      buildkit: false
    });

    expect(r2.success).toBe(true);
    expect(r2.build.cacheHits).toBeGreaterThan(0);

    eventBus.close();
  });

  it('reports failure when dockerfile is missing', async () => {
    const docker = new MockDocker();
    const eventBus = createEventBus();
    const executor = new BuildExecutor({
      projectPath: projectDir,
      eventBus,
      cache,
      dockerClient: docker as any
    });
    const r = await executor.executeBuild({
      context: projectDir,
      dockerfile: join(projectDir, 'NoSuchFile'),
      tag: 'x:latest',
      watch: false,
      json: false,
      noCache: false,
      buildkit: false
    });
    expect(r.success).toBe(false);
    expect(r.build.status).toBe('failed');
    eventBus.close();
  });
});