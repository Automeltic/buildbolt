import { resolve } from 'node:path';
import { FileWatcher } from '../core/watcher.js';
import type { BuildContext } from './buildContext.js';
import { OutputRenderer } from './outputRenderer.js';
import { buildCommand } from './build.js';
import { envInt } from '../env.js';

export async function watchCommand(ctx: BuildContext, flags: Record<string, string | boolean>, positional: string[]): Promise<number> {
  const renderer = new OutputRenderer();
  const dockerfile = (flags.dockerfile as string) ?? positional[0] ?? 'Dockerfile';
  const tag = (flags.tag as string) ?? (flags.t as string) ?? 'buildbolt-image:latest';

  const watchPaths = (ctx.config.watchPaths ?? []).map((p) => resolve(ctx.projectPath, p));
  const ignorePatterns = ctx.config.ignorePatterns ?? [];

  process.stdout.write(`\n👁  Watching ${watchPaths.join(', ')} for changes (debounce ${envInt('BUILDBOLT_WATCH_DEBOUNCE_MS', 500)}ms)\n`);
  process.stdout.write(`   dockerfile: ${resolve(ctx.projectPath, dockerfile)}\n`);
  process.stdout.write(`   image: ${tag}\n\n`);

  let building = false;
  let pending = false;

  const runBuild = async () => {
    if (building) {
      pending = true;
      return;
    }
    building = true;
    try {
      await buildCommand(ctx, flags, positional);
    } catch (err: any) {
      process.stderr.write(`Build failed: ${err?.message ?? err}\n`);
    } finally {
      building = false;
      if (pending) {
        pending = false;
        setTimeout(runBuild, 50);
      }
    }
  };

  await runBuild();

  const watcher = new FileWatcher({
    paths: watchPaths,
    ignore: ignorePatterns,
    debounceMs: envInt('BUILDBOLT_WATCH_DEBOUNCE_MS', 500),
    onChange: (path) => {
      process.stdout.write(`\n[change] ${path} — rebuilding...\n`);
      runBuild().catch(() => {});
    },
    onError: (err) => {
      process.stderr.write(`Watcher error: ${err.message}\n`);
    }
  });

  await watcher.start();

  const cleanup = async () => {
    await watcher.stop();
    await ctx.cache.close();
    ctx.db.close();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  return new Promise<number>(() => {
    // never resolves; runs until SIGINT
  });
}