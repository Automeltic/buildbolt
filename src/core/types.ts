export type BuildStatus = 'pending' | 'running' | 'success' | 'failed';
export type LayerStatus = 'cached' | 'building' | 'built' | 'failed';
export type CacheBackend = 'local' | 'redis';

export interface BuildConfig {
  watchPaths: string[];
  ignorePatterns: string[];
  registryUrl?: string;
  cacheBackend: CacheBackend;
  redisUrl?: string;
}

export interface Layer {
  id: string;
  buildId: string;
  stageName: string;
  layerIndex: number;
  command: string;
  hash: string;
  status: LayerStatus;
  durationMs: number | null;
  error?: string;
  output?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface Build {
  id: string;
  projectPath: string;
  dockerfilePath: string;
  status: BuildStatus;
  startedAt: number;
  finishedAt?: number;
  totalDurationMs?: number;
  cacheHits: number;
  cacheMisses: number;
  errorMessage?: string;
  createdAt: number;
}

export interface CacheEntry {
  hash: string;
  layerCommand: string;
  contextHash: string;
  createdAt: number;
  lastUsedAt: number;
  sizeBytes: number;
}

export interface CacheStats {
  totalEntries: number;
  totalSizeBytes: number;
  hitRate: number;
}

export type EventType =
  | 'build-start'
  | 'build-end'
  | 'build-error'
  | 'layer-start'
  | 'layer-end'
  | 'layer-error'
  | 'cache-hit'
  | 'cache-miss'
  | 'progress';

export interface BuildEvent {
  type: EventType;
  buildId?: string;
  layerId?: string;
  command?: string;
  stage?: string;
  status?: string;
  durationMs?: number;
  message?: string;
  error?: string;
  output?: string;
  timestamp: number;
}

export interface BuildResult {
  build: Build;
  layers: Layer[];
  cacheHitRate: number;
  totalDurationMs: number;
  success: boolean;
}

export interface BuildOptions {
  context: string;
  dockerfile: string;
  tag: string;
  watch: boolean;
  json: boolean;
  noCache: boolean;
  buildkit?: boolean;
  buildArgs?: Record<string, string>;
  target?: string;
}

export type PluginHooks = {
  preBuild?: (ctx: PluginContext) => Promise<void> | void;
  postBuild?: (ctx: PluginContext, result: BuildResult) => Promise<void> | void;
  cacheCheck?: (hash: string) => Promise<boolean> | boolean;
};

export interface PluginContext {
  buildId: string;
  projectPath: string;
  dockerfile: string;
  tag: string;
  layers: Layer[];
}