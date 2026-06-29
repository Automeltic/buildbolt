import { join, resolve } from 'node:path';
import { pathExists } from '../core/util.js';
import type { BuildContext } from './buildContext.js';
import { OutputRenderer } from './outputRenderer.js';

export async function buildCommand(ctx: BuildContext, flags: Record<string, string | boolean>, positional: string[]): Promise<number> {
  const renderer = new OutputRenderer();
  const dockerfile = (flags.dockerfile as string) ?? positional[0] ?? 'Dockerfile';
  const tag = (flags.tag as string) ?? (flags.t as string) ?? 'buildbolt-image:latest';
  const json = flags.json === true;
  const noCache = flags['no-cache'] === true || flags.noCache === true;
  const buildkit = flags.buildkit === undefined ? true : flags.buildkit !== false;
  const target = flags.target as string | undefined;

  const dockerfilePath = resolve(ctx.projectPath, dockerfile);
  if (!(await pathExists(dockerfilePath))) {
    if (json) {
      process.stdout.write(JSON.stringify({ success: false, error: `Dockerfile not found: ${dockerfilePath}` }) + '\n');
    } else {
      process.stderr.write(`Dockerfile not found: ${dockerfilePath}\n`);
    }
    return 1;
  }

  const buildArgs: Record<string, string> = {};
  for (const k of Object.keys(flags)) {
    if (k.startsWith('build-arg-')) buildArgs[k.slice('build-arg-'.length)] = String(flags[k]);
  }

  if (!json) renderer.renderBuildStart(tag, dockerfilePath);

  const result = await ctx.executor.executeBuild({
    context: ctx.projectPath,
    dockerfile: dockerfilePath,
    tag,
    watch: false,
    json,
    noCache,
    buildkit,
    target,
    buildArgs
  });

  ctx.db.insertBuild(result.build);
  for (const layer of result.layers) ctx.db.insertLayer(layer);
  ctx.db.updateBuild(result.build);

  const analytics = ctx.analytics.summarize(result);

  if (json) {
    renderer.renderJson(result, analytics);
  } else {
    let i = 0;
    for (const l of result.layers) renderer.renderLayer(l, i++, result.layers.length);
    if (!result.success) {
      const failed = result.layers.find((l) => l.status === 'failed');
      if (failed) renderer.renderLayerError(failed);
    }
    renderer.renderSummary(result, analytics);
    if (!result.success) {
      const suggestions = ctx.analytics.suggestFixes(result.layers);
      renderer.renderSuggestions(suggestions);
    }
  }

  return result.success ? 0 : 1;
}