import { join, resolve } from 'node:path';
import { envBool, envInt, envString, loadEnv } from '../env.js';
import { BuildBoltDb } from '../db/buildBoltDb.js';
import { SqliteCacheManager } from '../db/sqliteCache.js';
import type { CacheManager } from '../core/cacheManager.js';
import { createEventBus, type EventBus } from '../core/eventBus.js';
import { BuildExecutor } from '../core/buildExecutor.js';
import { AnalyticsCollector } from '../core/analytics.js';
import { loadBuildConfig } from '../core/configLoader.js';
import type { BuildConfig, BuildOptions } from '../core/types.js';

export interface BuildContext {
  projectPath: string;
  db: BuildBoltDb;
  cache: CacheManager;
  eventBus: EventBus;
  executor: BuildExecutor;
  analytics: AnalyticsCollector;
  config: BuildConfig;
  cachePath: string;
}

export async function createBuildContext(projectPath: string): Promise<BuildContext> {
  projectPath = resolve(projectPath);
  await loadEnv(projectPath);
  const cacheDir = envString('BUILDBOLT_DB_PATH', join(projectPath, '.buildbolt', 'buildbolt.sqlite'));
  const config = await loadBuildConfig(projectPath);

  const db = new BuildBoltDb(cacheDir);
  let cache: CacheManager;
  if (config.cacheBackend === 'redis' || envString('BUILDBOLT_CACHE_BACKEND', 'local') === 'redis') {
    const redisUrl = config.redisUrl ?? envString('BUILDBOLT_REDIS_URL', 'redis://localhost:6379');
    cache = await createRedisCache(redisUrl);
  } else {
    cache = new SqliteCacheManager(cacheDir, { maxEntries: envInt('BUILDBOLT_CACHE_MAX_ENTRIES', 1000) });
  }

  const eventBus = createEventBus();
  const executor = new BuildExecutor({
    projectPath,
    eventBus,
    cache,
    pluginsDir: envString('BUILDBOLT_PLUGIN_DIR', '')
  });
  const analytics = new AnalyticsCollector(eventBus);

  return { projectPath, db, cache, eventBus, executor, analytics, config, cachePath: cacheDir };
}

async function createRedisCache(redisUrl: string): Promise<CacheManager> {
  try {
    const { default: Redis } = await import('ioredis');
    const client = new Redis(redisUrl);
    const { RedisCacheManager } = await import('../db/redisCache.js');
    return new RedisCacheManager(client as any, { maxEntries: 1000 });
  } catch {
    const { SqliteCacheManager } = await import('../db/sqliteCache.js');
    const fallbackPath = join(process.cwd(), '.buildbolt', 'fallback-cache.sqlite');
    return new SqliteCacheManager(fallbackPath, { maxEntries: 1000 });
  }
}

export function buildOptionsFromFlags(flags: Record<string, string | boolean>, projectPath: string, defaults: { tag: string; dockerfile: string }): BuildOptions {
  const context = (flags.context as string) ?? projectPath;
  const dockerfile = (flags.dockerfile as string) ?? defaults.dockerfile;
  const tag = (flags.tag as string) ?? flags.t as string ?? defaults.tag;
  const watch = flags.watch === true;
  const json = flags.json === true;
  const noCache = flags['no-cache'] === true || flags.noCache === true;
  const buildkit = flags.buildkit === undefined ? envBool('BUILDBOLT_USE_BUILDKIT', true) : flags.buildkit !== false;
  const target = flags.target as string | undefined;
  const buildArgs: Record<string, string> = {};
  for (const k of Object.keys(flags)) {
    if (k.startsWith('build-arg-')) {
      buildArgs[k.slice('build-arg-'.length)] = String(flags[k]);
    }
  }
  return { context, dockerfile, tag, watch, json, noCache, buildkit, target, buildArgs };
}