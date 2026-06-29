import chalk from 'chalk';
import type { BuildResult, Layer } from '../core/types.js';
import type { BuildAnalytics } from '../core/analytics.js';
import { formatDuration, truncate } from '../core/util.js';

export class OutputRenderer {
  renderBuildStart(tag: string, dockerfile: string): void {
    process.stdout.write(chalk.bold.cyan('\n⚡ BuildBolt — starting build\n'));
    process.stdout.write(chalk.gray(`   image: ${tag}\n`));
    process.stdout.write(chalk.gray(`   dockerfile: ${dockerfile}\n\n`));
  }

  renderLayer(layer: Layer, index: number, total: number): void {
    const prefix = chalk.gray(`[${index + 1}/${total}]`);
    const stage = layer.stageName ? chalk.magenta(`(${layer.stageName}) `) : '';
    const cmd = truncate(layer.command, 80);
    let status: string;
    switch (layer.status) {
      case 'cached':
        status = chalk.green('CACHED');
        break;
      case 'building':
        status = chalk.yellow('BUILDING');
        break;
      case 'built':
        status = chalk.blue(`BUILT ${formatDuration(layer.durationMs ?? 0)}`);
        break;
      case 'failed':
        status = chalk.red('FAILED');
        break;
      default:
        status = chalk.gray(layer.status);
    }
    process.stdout.write(`${prefix} ${stage}${status}  ${chalk.gray(cmd)}\n`);
  }

  renderLayerError(layer: Layer): void {
    process.stdout.write(chalk.red(`\n✖ Layer failed: ${layer.command}\n`));
    if (layer.error) process.stdout.write(chalk.red(`  error: ${layer.error}\n`));
    if (layer.output) {
      const lines = layer.output.split(/\r?\n/).filter(Boolean).slice(-10);
      process.stdout.write(chalk.gray('  last output:\n'));
      for (const l of lines) process.stdout.write(chalk.gray(`    ${l}\n`));
    }
  }

  renderSummary(result: BuildResult, analytics?: BuildAnalytics): void {
    const status = result.success ? chalk.green('SUCCESS') : chalk.red('FAILED');
    process.stdout.write(chalk.bold(`\n━ Build ${status} ━\n`));
    process.stdout.write(chalk.gray(`   total: ${formatDuration(result.totalDurationMs)}\n`));
    process.stdout.write(chalk.gray(`   cache: ${result.build.cacheHits} hits / ${result.build.cacheMisses} misses (${(result.cacheHitRate * 100).toFixed(1)}% hit rate)\n`));
    if (analytics && analytics.perStage.length > 1) {
      process.stdout.write(chalk.gray('   per stage:\n'));
      for (const s of analytics.perStage) {
        process.stdout.write(chalk.gray(`     ${s.stage}: ${formatDuration(s.durationMs)} (${s.cacheHits} hit, ${s.cacheMisses} miss, ${s.layerCount} layers)\n`));
      }
    }
    if (analytics && analytics.slowestLayers.length > 0) {
      process.stdout.write(chalk.gray('   slowest layers:\n'));
      for (const l of analytics.slowestLayers.slice(0, 3)) {
        process.stdout.write(chalk.gray(`     ${formatDuration(l.durationMs)} — ${truncate(l.command, 60)}\n`));
      }
    }
    if (analytics && analytics.errors.length > 0) {
      process.stdout.write(chalk.red('   errors:\n'));
      for (const e of analytics.errors) {
        process.stdout.write(chalk.red(`     ${truncate(e.command, 60)}: ${truncate(e.error, 100)}\n`));
      }
    }
    process.stdout.write('\n');
  }

  renderSuggestions(suggestions: string[]): void {
    if (suggestions.length === 0) return;
    process.stdout.write(chalk.yellow('\n💡 Suggested fixes:\n'));
    for (const s of suggestions) process.stdout.write(chalk.yellow(`   • ${s}\n`));
    process.stdout.write('\n');
  }

  renderJson(result: BuildResult, analytics?: BuildAnalytics): void {
    const payload = {
      build: result.build,
      layers: result.layers,
      analytics: analytics ?? null,
      cacheHitRate: result.cacheHitRate,
      totalDurationMs: result.totalDurationMs,
      success: result.success
    };
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  }

  renderProgress(message: string): void {
    if (message) process.stdout.write(chalk.gray(`   ${message}\n`));
  }
}