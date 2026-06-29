import { config as dotenvConfig } from 'dotenv';
import { pathExists } from './core/util.js';
import { join } from 'node:path';

let loaded = false;

export async function loadEnv(cwd: string = process.cwd()): Promise<void> {
  if (loaded) return;
  loaded = true;
  const envPath = join(cwd, '.env');
  if (await pathExists(envPath)) {
    dotenvConfig({ path: envPath });
  }
}

export function envString(key: string, fallback: string): string {
  const v = process.env[key];
  return v === undefined || v === '' ? fallback : v;
}

export function envInt(key: string, fallback: number): number {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback;
  const n = parseInt(v, 10);
  return Number.isNaN(n) ? fallback : n;
}

export function envBool(key: string, fallback: boolean): boolean {
  const v = process.env[key];
  if (v === undefined || v === '') return fallback;
  return v === '1' || v.toLowerCase() === 'true' || v.toLowerCase() === 'yes';
}