import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { glob } from 'glob';
import { minimatchWrapper } from './ignore.js';

export function sha256(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

export interface FileFingerprint {
  path: string;
  mtime: number;
  size: number;
  hash: string;
}

export async function hashFile(path: string): Promise<string> {
  const data = await readFile(path);
  return sha256(data);
}

export async function computeContextHash(
  baseDir: string,
  paths: string[],
  ignorePatterns: string[] = []
): Promise<string> {
  const hashes: string[] = [];

  for (const p of paths) {
    const full = join(baseDir, p);
    const matches = await glob(p, { cwd: baseDir, nodir: true, dot: true, ignore: ignorePatterns });
    if (matches.length === 0) {
      const direct = await safeStat(full);
      if (direct) matches.push(p);
    }
    for (const m of matches) {
      const abs = join(baseDir, m);
      const rel = relative(baseDir, abs).split(sep).join('/');
      if (minimatchWrapper(rel, ignorePatterns)) continue;
      try {
        const h = await hashFile(abs);
        const s = await stat(abs);
        hashes.push(`${rel}:${s.mtimeMs}:${s.size}:${h}`);
      } catch {
        hashes.push(`${rel}:deleted`);
      }
    }
  }

  hashes.sort();
  return sha256(hashes.join('\n'));
}

export function computeLayerHash(command: string, contextHash: string): string {
  return sha256(`${command}\n${contextHash}`);
}

async function safeStat(p: string) {
  try {
    const s = await stat(p);
    if (s.isFile()) return true;
    return false;
  } catch {
    return false;
  }
}