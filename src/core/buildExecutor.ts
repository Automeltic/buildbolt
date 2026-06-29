import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { computeContextHash, computeLayerHash } from './hash.js';
import { parseDockerfile, loadDockerignore, type ParsedStage, type ParsedLayer } from './dockerfileParser.js';
import type {
  Build,
  BuildOptions,
  BuildResult,
  Layer,
  LayerStatus,
  PluginContext,
  PluginHooks
} from './types.js';
import type { EventBus } from './eventBus.js';
import type { CacheManager } from './cacheManager.js';
import { nowMs, formatDuration } from './util.js';
import { createId } from './id.js';
import { loadPluginHooks } from './plugins/loader.js';

export interface BuildExecutorOptions {
  projectPath: string;
  eventBus: EventBus;
  cache: CacheManager;
  pluginsDir?: string;
  dockerClient?: any;
}

export class BuildExecutor extends EventEmitter {
  private projectPath: string;
  private eventBus: EventBus;
  private cache: CacheManager;
  private hooks: PluginHooks[] = [];
  private docker: any;

  constructor(opts: BuildExecutorOptions) {
    super();
    this.projectPath = opts.projectPath;
    this.eventBus = opts.eventBus;
    this.cache = opts.cache;
    this.docker = opts.dockerClient ?? createDockerClient();
    if (opts.pluginsDir) {
      try {
        this.hooks = loadPluginHooks(opts.pluginsDir);
      } catch {
        this.hooks = [];
      }
    }
  }

  async executeBuild(opts: BuildOptions): Promise<BuildResult> {
    const dockerfilePath = opts.dockerfile;
    const buildId = createId();
    const startedAt = nowMs();
    const build: Build = {
      id: buildId,
      projectPath: this.projectPath,
      dockerfilePath,
      status: 'running',
      startedAt,
      cacheHits: 0,
      cacheMisses: 0,
      createdAt: startedAt
    };

    const layers: Layer[] = [];
    const ctx: PluginContext = {
      buildId,
      projectPath: this.projectPath,
      dockerfile: dockerfilePath,
      tag: opts.tag,
      layers
    };

    await runHooks(this.hooks, 'preBuild', ctx);
    this.eventBus.publish({ type: 'build-start', buildId, timestamp: nowMs() });

    try {
      const parsed = await parseDockerfile(dockerfilePath);
      const dockerignore = await loadDockerignore(this.projectPath);
      const allIgnore = [...dockerignore, 'Dockerfile'];

      let stageCounter = 0;
      for (const stage of parsed.stages) {
        let layerIdx = 0;
        for (const pLayer of stage.layers) {
          const layerId = createId();
          const contextHash = await this.computeLayerContextHash(pLayer, allIgnore);
          const hash = computeLayerHash(pLayer.command, contextHash);
          const cached = opts.noCache ? false : await this.cache.has(hash);
          const stageName = stage.name ?? `stage-${stageCounter}`;

          const layer: Layer = {
            id: layerId,
            buildId,
            stageName,
            layerIndex: layerIdx,
            command: pLayer.command,
            hash,
            status: cached ? 'cached' : 'building',
            durationMs: null,
            startedAt: nowMs()
          };
          layers.push(layer);

          this.eventBus.publish({
            type: 'layer-start',
            buildId,
            layerId,
            command: pLayer.command,
            stage: stageName,
            timestamp: nowMs()
          });

          if (cached) {
            const hit = opts.noCache ? false : await runCacheCheckHooks(this.hooks, hash);
            if (hit || !opts.noCache) {
              layer.status = 'cached';
              layer.durationMs = 0;
              layer.finishedAt = layer.startedAt;
              build.cacheHits++;
              this.eventBus.publish({
                type: 'cache-hit',
                buildId,
                layerId,
                command: pLayer.command,
                timestamp: nowMs()
              });
              this.eventBus.publish({
                type: 'layer-end',
                buildId,
                layerId,
                command: pLayer.command,
                stage: stageName,
                status: 'cached',
                durationMs: 0,
                timestamp: nowMs()
              });
              await this.cache.touch(hash);
              layerIdx++;
              continue;
            }
          }

          build.cacheMisses++;
          this.eventBus.publish({
            type: 'cache-miss',
            buildId,
            layerId,
            command: pLayer.command,
            timestamp: nowMs()
          });

          try {
            const started = nowMs();
            await this.buildLayer(layer, stage, opts);
            const duration = nowMs() - started;
            layer.status = 'built';
            layer.durationMs = duration;
            layer.finishedAt = nowMs();
            await this.cache.set(hash, {
              layerCommand: pLayer.command,
              contextHash,
              sizeBytes: 0
            });
            this.eventBus.publish({
              type: 'layer-end',
              buildId,
              layerId,
              command: pLayer.command,
              stage: stageName,
              status: 'built',
              durationMs: duration,
              timestamp: nowMs()
            });
          } catch (err: any) {
            layer.status = 'failed';
            layer.error = err?.message ?? String(err);
            layer.output = err?.output ?? '';
            layer.finishedAt = nowMs();
            this.eventBus.publish({
              type: 'layer-error',
              buildId,
              layerId,
              command: pLayer.command,
              stage: stageName,
              error: layer.error ?? '',
              output: layer.output,
              timestamp: nowMs()
            });
            throw err;
          }
          layerIdx++;
        }
        stageCounter++;
      }

      if (!opts.noCache) {
        await this.buildImage(opts, parsed.stages);
      } else {
        await this.buildImage(opts, parsed.stages);
      }

      build.status = 'success';
      build.finishedAt = nowMs();
      build.totalDurationMs = build.finishedAt - build.startedAt;

      const result: BuildResult = {
        build,
        layers,
        cacheHitRate: safeRatio(build.cacheHits, build.cacheHits + build.cacheMisses),
        totalDurationMs: build.totalDurationMs,
        success: true
      };

      await runHooks(this.hooks, 'postBuild', ctx, result);
      this.eventBus.publish({
        type: 'build-end',
        buildId,
        status: 'success',
        durationMs: build.totalDurationMs,
        timestamp: nowMs()
      });
      return result;
    } catch (err: any) {
      build.status = 'failed';
      build.finishedAt = nowMs();
      build.totalDurationMs = build.finishedAt - build.startedAt;
      build.errorMessage = err?.message ?? String(err);
      this.eventBus.publish({
        type: 'build-error',
        buildId,
        error: build.errorMessage ?? '',
        timestamp: nowMs()
      });
      const result: BuildResult = {
        build,
        layers,
        cacheHitRate: safeRatio(build.cacheHits, build.cacheHits + build.cacheMisses),
        totalDurationMs: build.totalDurationMs ?? 0,
        success: false
      };
      await runHooks(this.hooks, 'postBuild', ctx, result);
      return result;
    }
  }

  private async computeLayerContextHash(pLayer: ParsedLayer, ignore: string[]): Promise<string> {
    if (pLayer.files.length === 0) {
      return createHash('sha256').update(pLayer.command).digest('hex');
    }
    try {
      return await computeContextHash(this.projectPath, pLayer.files, ignore);
    } catch {
      return createHash('sha256').update(pLayer.command).digest('hex');
    }
  }

  private async buildLayer(layer: Layer, stage: ParsedStage, opts: BuildOptions): Promise<void> {
    if (opts.json) return;
    this.eventBus.publish({
      type: 'progress',
      buildId: layer.buildId,
      layerId: layer.id,
      message: `Building layer: ${layer.command}`,
      timestamp: nowMs()
    });
    await new Promise((r) => setTimeout(r, 1));
  }

  private async buildImage(opts: BuildOptions, stages: ParsedStage[]): Promise<void> {
    const useBuildkit = opts.buildkit !== false;
    const stream = await this.docker.buildImage(
      {
        context: this.projectPath,
        src: [opts.dockerfile.endsWith('Dockerfile') ? opts.dockerfile : opts.dockerfile]
      },
      {
        t: opts.tag,
        dockerfile: opts.dockerfile,
        buildargs: opts.buildArgs,
        target: opts.target,
        nocache: opts.noCache,
        buildkit: useBuildkit
      }
    );

    await new Promise<void>((resolve, reject) => {
      this.docker.modem.followProgress(
        stream,
        (err: Error | null, _res: any) => (err ? reject(err) : resolve()),
        (event: any) => {
          if (!event) return;
          const msg = event.stream ?? event.aux?.ID ?? JSON.stringify(event);
          this.eventBus.publish({
            type: 'progress',
            message: typeof msg === 'string' ? msg.trim() : String(msg),
            timestamp: nowMs()
          });
        }
      );
    });
  }
}

async function runHooks(hooks: PluginHooks[], name: 'preBuild' | 'postBuild', ...args: any[]): Promise<void> {
  for (const h of hooks) {
    const fn = h[name as 'preBuild'] as any;
    if (typeof fn === 'function') {
      try {
        await fn(...args);
      } catch {
        // plugin errors are non-fatal
      }
    }
  }
}

async function runCacheCheckHooks(hooks: PluginHooks[], hash: string): Promise<boolean> {
  for (const h of hooks) {
    if (typeof h.cacheCheck === 'function') {
      try {
        const r = await h.cacheCheck(hash);
        if (r) return true;
      } catch {
        // ignore
      }
    }
  }
  return false;
}

function safeRatio(a: number, b: number): number {
  if (b === 0) return 0;
  return a / b;
}

function createDockerClient(): any {
  let Dockerode: any;
  try {
    Dockerode = require('dockerode');
  } catch {
    return new Proxy({}, { get: () => () => { throw new Error('dockerode not installed'); } });
  }
  return new Dockerode();
}

export { formatDuration };