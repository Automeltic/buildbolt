import { describe, it, expect } from 'vitest';
import { sha256, computeLayerHash, computeContextHash } from '../src/core/hash.js';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

describe('hash', () => {
  it('sha256 produces stable 64-char hex', () => {
    expect(sha256('hello')).toMatch(/^[a-f0-9]{64}$/);
    expect(sha256('hello')).toBe(sha256('hello'));
    expect(sha256('hello')).not.toBe(sha256('world'));
  });

  it('computeLayerHash combines command + context', () => {
    const a = computeLayerHash('RUN echo a', 'ctx-1');
    const b = computeLayerHash('RUN echo a', 'ctx-2');
    const c = computeLayerHash('RUN echo b', 'ctx-1');
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
  });

  it('computeContextHash hashes files in directory', async () => {
    const dir = join(tmpdir(), `bb-hash-${randomUUID()}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'a.txt'), 'hello');
    writeFileSync(join(dir, 'b.txt'), 'world');
    const h1 = await computeContextHash(dir, ['a.txt', 'b.txt'], []);
    const h2 = await computeContextHash(dir, ['a.txt', 'b.txt'], []);
    expect(h1).toBe(h2);
    writeFileSync(join(dir, 'a.txt'), 'changed');
    const h3 = await computeContextHash(dir, ['a.txt', 'b.txt'], []);
    expect(h3).not.toBe(h1);
    rmSync(dir, { recursive: true, force: true });
  });

  it('computeContextHash respects ignore patterns', async () => {
    const dir = join(tmpdir(), `bb-ignore-${randomUUID()}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'keep.txt'), 'a');
    writeFileSync(join(dir, 'ignore.txt'), 'b');
    const h1 = await computeContextHash(dir, ['*.txt'], ['ignore.txt']);
    writeFileSync(join(dir, 'ignore.txt'), 'changed');
    const h2 = await computeContextHash(dir, ['*.txt'], ['ignore.txt']);
    expect(h1).toBe(h2);
    rmSync(dir, { recursive: true, force: true });
  });
});