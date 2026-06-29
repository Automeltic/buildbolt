import { join } from 'node:path';
import { readFile } from 'node:fs/promises';
import { pathExists } from './util.js';
import type { BuildConfig, CacheBackend } from './types.js';

const DEFAULT_CONFIG: BuildConfig = {
  watchPaths: ['./'],
  ignorePatterns: ['node_modules', '.git', 'dist', 'build', '.buildbolt'],
  cacheBackend: 'local'
};

export async function loadBuildConfig(projectPath: string): Promise<BuildConfig> {
  const candidates = [
    'buildbolt.config.ts',
    'buildbolt.config.mts',
    'buildbolt.config.js',
    'buildbolt.config.cjs',
    '.buildboltrc',
    '.buildboltrc.json',
    '.buildboltrc.yaml',
    '.buildboltrc.yml'
  ];

  for (const c of candidates) {
    const full = join(projectPath, c);
    if (await pathExists(full)) {
      const content = await readFile(full, 'utf8');
      return normalizeConfig(parseConfigFile(content, c));
    }
  }

  return { ...DEFAULT_CONFIG };
}

function parseConfigFile(content: string, filename: string): Partial<BuildConfig> {
  if (filename.endsWith('.json') || filename === '.buildboltrc') {
    try {
      return JSON.parse(content);
    } catch {
      throw new Error(`Invalid JSON config in ${filename}`);
    }
  }
  if (filename.endsWith('.yaml') || filename.endsWith('.yml')) {
    return parseSimpleYaml(content);
  }
  if (filename.endsWith('.ts') || filename.endsWith('.mts')) {
    return parseSimpleTsExport(content);
  }
  if (filename.endsWith('.js') || filename.endsWith('.cjs')) {
    return parseSimpleJsExport(content);
  }
  return {};
}

function parseSimpleYaml(content: string): Partial<BuildConfig> {
  const result: any = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    result[key] = parseYamlValue(val);
  }
  return result;
}

function parseYamlValue(val: string): any {
  if (!val) return '';
  if (val.startsWith('[') && val.endsWith(']')) {
    return val.slice(1, -1).split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (val === 'true') return true;
  if (val === 'false') return false;
  return val;
}

function parseSimpleTsExport(content: string): Partial<BuildConfig> {
  const jsonish = content
    .replace(/export\s+default\s+/, '')
    .replace(/defineConfig\(\s*/, '')
    .replace(/\)\s*;?\s*$/, '')
    .replace(/import.*?from.*?;\s*/g, '')
    .replace(/\bconst\s+\w+\s*[:=]\s*/g, '')
    .replace(/;\s*$/g, '');
  return evalConfigObject(jsonish);
}

function parseSimpleJsExport(content: string): Partial<BuildConfig> {
  const jsonish = content
    .replace(/module\.exports\s*=\s*/, '')
    .replace(/export\s+default\s+/, '')
    .replace(/;\s*$/g, '');
  return evalConfigObject(jsonish);
}

function evalConfigObject(src: string): Partial<BuildConfig> {
  try {
    const fn = new Function(`return (${src});`);
    return fn();
  } catch {
    try {
      return JSON.parse(src);
    } catch {
      return {};
    }
  }
}

function normalizeConfig(partial: Partial<BuildConfig>): BuildConfig {
  const cfg: BuildConfig = { ...DEFAULT_CONFIG, ...partial };
  if (cfg.cacheBackend && !['local', 'redis'].includes(cfg.cacheBackend)) {
    cfg.cacheBackend = 'local' as CacheBackend;
  }
  if (!Array.isArray(cfg.watchPaths) || cfg.watchPaths.length === 0) {
    cfg.watchPaths = DEFAULT_CONFIG.watchPaths;
  }
  if (!Array.isArray(cfg.ignorePatterns)) {
    cfg.ignorePatterns = DEFAULT_CONFIG.ignorePatterns;
  }
  return cfg;
}