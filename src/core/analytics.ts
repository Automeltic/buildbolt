import type { BuildEvent, BuildResult, Layer } from './types.js';
import type { EventBus } from './eventBus.js';

export interface LayerTiming {
  layerId: string;
  command: string;
  stage: string;
  durationMs: number;
  status: string;
}

export interface BuildAnalytics {
  buildId: string;
  totalDurationMs: number;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRate: number;
  perStage: StageAnalytics[];
  perLayer: LayerTiming[];
  errors: Array<{ layerId: string; command: string; error: string }>;
  slowestLayers: LayerTiming[];
}

export interface StageAnalytics {
  stage: string;
  durationMs: number;
  cacheHits: number;
  cacheMisses: number;
  layerCount: number;
}

export class AnalyticsCollector {
  private timings = new Map<string, { start: number; end?: number; command: string; stage: string; status?: string; error?: string }>();

  constructor(eventBus: EventBus) {
    eventBus.subscribe('layer-start', (e) => {
      if (!e.layerId) return;
      this.timings.set(e.layerId, {
        start: e.timestamp,
        command: e.command ?? '',
        stage: e.stage ?? ''
      });
    });
    eventBus.subscribe('layer-end', (e) => {
      if (!e.layerId) return;
      const t = this.timings.get(e.layerId);
      if (t) {
        t.end = e.timestamp;
        t.status = e.status;
      }
    });
    eventBus.subscribe('layer-error', (e) => {
      if (!e.layerId) return;
      const t = this.timings.get(e.layerId);
      if (t) {
        t.end = e.timestamp;
        t.status = 'failed';
        t.error = e.error;
      }
    });
  }

  summarize(result: BuildResult): BuildAnalytics {
    const perLayer: LayerTiming[] = result.layers.map((l) => ({
      layerId: l.id,
      command: l.command,
      stage: l.stageName,
      durationMs: l.durationMs ?? 0,
      status: l.status
    }));

    const stages = new Map<string, StageAnalytics>();
    for (const l of result.layers) {
      const s = stages.get(l.stageName) ?? {
        stage: l.stageName,
        durationMs: 0,
        cacheHits: 0,
        cacheMisses: 0,
        layerCount: 0
      };
      s.durationMs += l.durationMs ?? 0;
      if (l.status === 'cached') s.cacheHits++;
      else s.cacheMisses++;
      s.layerCount++;
      stages.set(l.stageName, s);
    }

    const errors = result.layers
      .filter((l) => l.status === 'failed' && l.error)
      .map((l) => ({ layerId: l.id, command: l.command, error: l.error ?? '' }));

    return {
      buildId: result.build.id,
      totalDurationMs: result.totalDurationMs,
      cacheHits: result.build.cacheHits,
      cacheMisses: result.build.cacheMisses,
      cacheHitRate: result.cacheHitRate,
      perStage: Array.from(stages.values()),
      perLayer,
      errors,
      slowestLayers: [...perLayer].sort((a, b) => b.durationMs - a.durationMs).slice(0, 5)
    };
  }

  suggestFixes(layers: Layer[]): string[] {
    const suggestions: string[] = [];
    for (const l of layers) {
      if (l.status !== 'failed' || !l.error) continue;
      const cmd = l.command.toUpperCase();
      const err = (l.error + ' ' + (l.output ?? '')).toLowerCase();
      if (cmd.startsWith('COPY') || cmd.startsWith('ADD')) {
        if (err.includes('no such file') || err.includes('not found')) {
          suggestions.push(`Layer "${l.command}": source file missing. Check the path exists relative to the build context.`);
        }
      } else if (cmd.startsWith('RUN')) {
        if (err.includes('npm err') || err.includes('pnpm') || err.includes('yarn')) {
          suggestions.push(`Layer "${l.command}": package manager error. Verify package.json exists and deps are resolvable.`);
        } else if (err.includes('command not found') || err.includes('not found')) {
          suggestions.push(`Layer "${l.command}": command not found. Ensure the binary is installed in the base image.`);
        } else if (err.includes('permission denied')) {
          suggestions.push(`Layer "${l.command}": permission denied. Consider adding a non-root USER or chmod.`);
        }
      } else if (cmd.startsWith('FROM')) {
        if (err.includes('manifest unknown') || err.includes('not found')) {
          suggestions.push(`Layer "${l.command}": base image not found. Verify the image name and tag.`);
        }
      }
    }
    return suggestions;
  }
}