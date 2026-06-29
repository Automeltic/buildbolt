import type { BuildContext } from './buildContext.js';

export async function cacheCommand(ctx: BuildContext, flags: Record<string, string | boolean>, _positional: string[]): Promise<number> {
  const sub = flags.all === true ? 'all' : flags.hash ? 'hash' : 'stats';

  if (flags.clear === true) {
    if (flags.hash && typeof flags.hash === 'string') {
      await ctx.cache.delete(flags.hash as string);
      process.stdout.write(`Deleted cache entry: ${flags.hash}\n`);
    } else {
      await ctx.cache.clear();
      process.stdout.write('Cache cleared.\n');
    }
    return 0;
  }

  if (sub === 'hash' && typeof flags.hash === 'string') {
    const entry = await ctx.cache.get(flags.hash);
    if (!entry) {
      process.stdout.write(`No cache entry for hash: ${flags.hash}\n`);
      return 1;
    }
    process.stdout.write(JSON.stringify(entry, null, 2) + '\n');
    return 0;
  }

  const stats = await ctx.cache.stats();
  process.stdout.write(JSON.stringify(stats, null, 2) + '\n');
  return 0;
}