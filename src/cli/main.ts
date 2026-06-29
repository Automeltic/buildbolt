#!/usr/bin/env node
import { parseArgs, flagString } from './parser.js';
import { createBuildContext } from './buildContext.js';
import { resolve } from 'node:path';
import { createLogger } from '../core/logger.js';
import { buildCommand } from './commands/build.js';
import { watchCommand } from './commands/watch.js';
import { cacheCommand } from './commands/cache.js';
import { inspectCommand } from './commands/inspect.js';
import { dashboardCommand } from './commands/dashboard.js';
import { loadEnv } from '../env.js';

const HELP = `BuildBolt — smart Docker build accelerator

Usage:
  buildbolt <command> [options]

Commands:
  build      Build a Docker image with layer caching and analytics
  watch      Watch for file changes and rebuild automatically
  cache      Inspect or clear the layer cache
  inspect    Show details of a previous build
  dashboard  Start the web dashboard (REST + WebSocket)

Global options:
  --help, -h     Show this help
  --version, -v  Print version

Common 'build'/'watch' options:
  --dockerfile <path>   Path to Dockerfile (default: Dockerfile)
  --tag, -t <name>      Image tag (default: buildbolt-image:latest)
  --context <dir>       Build context directory (default: cwd)
  --target <stage>      Build a specific stage
  --build-arg-<k>=<v>   Pass a build argument
  --no-cache            Skip cache lookups
  --buildkit/--no-buildkit  Toggle BuildKit (default: enabled)
  --json                Emit machine-readable JSON output (for CI)

'cache' options:
  --clear           Clear all cache entries
  --hash <sha256>   Operate on a specific layer hash
  (no flags)        Print cache statistics

'dashboard' options:
  --port <n>   Port (default: 3000 or BUILDBOLT_DASHBOARD_PORT)
  --host <h>   Bind host (default: 127.0.0.1)

Environment variables (see .env.example):
  BUILDBOLT_DB_PATH, BUILDBOLT_CACHE_BACKEND, BUILDBOLT_REDIS_URL,
  BUILDBOLT_DASHBOARD_PORT, BUILDBOLT_LOG_LEVEL, BUILDBOLT_WATCH_DEBOUNCE_MS,
  BUILDBOLT_CACHE_MAX_ENTRIES, BUILDBOLT_USE_BUILDKIT, BUILDBOLT_PLUGIN_DIR
`;

async function main(): Promise<void> {
  const args = parseArgs(process.argv);
  await loadEnv(process.cwd());
  const logger = createLogger('buildbolt');

  if (args.flags.help) {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (args.flags.version) {
    const pkg = await loadPackageVersion();
    process.stdout.write(`buildbolt ${pkg}\n`);
    process.exit(0);
  }

  if (!args.command) {
    process.stdout.write(HELP);
    process.exit(0);
  }

  const projectPath = resolve(flagString(args.flags, 'context', process.cwd()));

  try {
    switch (args.command) {
      case 'build': {
        const ctx = await createBuildContext(projectPath);
        const code = await buildCommand(ctx, args.flags, args.positional);
        await ctx.cache.close();
        ctx.db.close();
        process.exit(code);
      }
      case 'watch': {
        const ctx = await createBuildContext(projectPath);
        await watchCommand(ctx, args.flags, args.positional);
        break;
      }
      case 'cache': {
        const ctx = await createBuildContext(projectPath);
        const code = await cacheCommand(ctx, args.flags, args.positional);
        await ctx.cache.close();
        ctx.db.close();
        process.exit(code);
      }
      case 'inspect': {
        const ctx = await createBuildContext(projectPath);
        const code = await inspectCommand(ctx, args.flags, args.positional);
        ctx.db.close();
        process.exit(code);
      }
      case 'dashboard': {
        const ctx = await createBuildContext(projectPath);
        await dashboardCommand(ctx, args.flags, args.positional);
        break;
      }
      default: {
        process.stderr.write(`Unknown command: ${args.command}\n\n`);
        process.stdout.write(HELP);
        process.exit(1);
      }
    }
  } catch (err: any) {
    logger.error({ err: err?.message ?? String(err) }, 'buildbolt failed');
    process.stderr.write(`Error: ${err?.message ?? String(err)}\n`);
    process.exit(1);
  }
}

async function loadPackageVersion(): Promise<string> {
  try {
    const { readFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const here = fileURLToPath(import.meta.url);
    const pkgPath = join(here, '..', '..', '..', 'package.json');
    const raw = await readFile(pkgPath, 'utf8');
    return JSON.parse(raw).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

main().catch((err) => {
  process.stderr.write(`Fatal: ${err?.message ?? err}\n`);
  process.exit(1);
});