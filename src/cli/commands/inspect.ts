import type { BuildContext } from './buildContext.js';

export async function inspectCommand(ctx: BuildContext, _flags: Record<string, string | boolean>, positional: string[]): Promise<number> {
  const buildId = positional[0];
  if (!buildId) {
    const builds = ctx.db.listBuilds(10);
    process.stdout.write('Recent builds:\n');
    for (const b of builds) {
      process.stdout.write(`  ${b.id}  ${b.status}  ${new Date(b.startedAt).toISOString()}  hits=${b.cacheHits} misses=${b.cacheMisses}\n`);
    }
    return 0;
  }

  const build = ctx.db.getBuild(buildId);
  if (!build) {
    process.stderr.write(`Build not found: ${buildId}\n`);
    return 1;
  }

  const layers = ctx.db.listLayers(buildId);
  process.stdout.write(JSON.stringify({ build, layers }, null, 2) + '\n');
  return 0;
}