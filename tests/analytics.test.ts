import { describe, it, expect } from 'vitest';
import { AnalyticsCollector } from '../src/core/analytics.js';
import { createEventBus } from '../src/core/eventBus.js';
import type { BuildResult, Layer } from '../src/core/types.js';

function makeLayer(over: Partial<Layer>): Layer {
  return {
    id: 'l-' + Math.random().toString(36).slice(2),
    buildId: 'b1',
    stageName: 'builder',
    layerIndex: 0,
    command: 'RUN x',
    hash: 'h',
    status: 'built',
    durationMs: 100,
    ...over
  } as Layer;
}

describe('AnalyticsCollector', () => {
  it('summarizes build results', () => {
    const bus = createEventBus();
    const analytics = new AnalyticsCollector(bus);
    const layers: Layer[] = [
      makeLayer({ stageName: 'builder', layerIndex: 0, command: 'FROM alpine', status: 'cached', durationMs: 0 }),
      makeLayer({ stageName: 'builder', layerIndex: 1, command: 'RUN npm install', status: 'built', durationMs: 2000 }),
      makeLayer({ stageName: 'runtime', layerIndex: 0, command: 'FROM nginx', status: 'built', durationMs: 500 })
    ];
    const result: BuildResult = {
      build: {
        id: 'b1',
        projectPath: '/p',
        dockerfilePath: '/p/Dockerfile',
        status: 'success',
        startedAt: 0,
        finishedAt: 2500,
        totalDurationMs: 2500,
        cacheHits: 1,
        cacheMisses: 2,
        createdAt: 0
      },
      layers,
      cacheHitRate: 1 / 3,
      totalDurationMs: 2500,
      success: true
    };
    const summary = analytics.summarize(result);
    expect(summary.cacheHits).toBe(1);
    expect(summary.cacheMisses).toBe(2);
    expect(summary.perStage).toHaveLength(2);
    expect(summary.perStage.find((s) => s.stage === 'builder')!.layerCount).toBe(2);
    expect(summary.slowestLayers[0].command).toBe('RUN npm install');
    expect(summary.errors).toEqual([]);
    bus.close();
  });

  it('suggests fixes for common errors', () => {
    const bus = createEventBus();
    const analytics = new AnalyticsCollector(bus);
    const layers: Layer[] = [
      makeLayer({ command: 'COPY package.json .', status: 'failed', error: 'no such file' }),
      makeLayer({ command: 'RUN npm install', status: 'failed', error: 'npm ERR! missing dep' }),
      makeLayer({ command: 'RUN chmod +x script', status: 'failed', error: 'permission denied' }),
      makeLayer({ command: 'FROM nonexistent:tag', status: 'failed', error: 'manifest unknown' })
    ];
    const suggestions = analytics.suggestFixes(layers);
    expect(suggestions.length).toBeGreaterThanOrEqual(4);
    expect(suggestions.some((s) => s.includes('source file missing'))).toBe(true);
    expect(suggestions.some((s) => s.includes('package manager'))).toBe(true);
    expect(suggestions.some((s) => s.includes('permission'))).toBe(true);
    expect(suggestions.some((s) => s.includes('base image'))).toBe(true);
    bus.close();
  });
});