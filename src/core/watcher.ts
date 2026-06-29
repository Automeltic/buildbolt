import { watch, type FSWatcher } from 'chokidar';
import { debounce } from './util-extra.js';

export interface WatchOptions {
  paths: string[];
  ignore: string[];
  debounceMs: number;
  onChange: (path: string) => void;
  onError?: (err: Error) => void;
}

export class FileWatcher {
  private watcher: FSWatcher | null = null;
  private debouncedChange: (path: string) => void;

  constructor(private opts: WatchOptions) {
    this.debouncedChange = debounce((path: string) => opts.onChange(path), opts.debounceMs);
  }

  async start(): Promise<void> {
    this.watcher = watch(this.opts.paths, {
      ignored: this.opts.ignore,
      persistent: true,
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 }
    });
    this.watcher.on('change', (path) => this.debouncedChange(path));
    this.watcher.on('add', (path) => this.debouncedChange(path));
    this.watcher.on('unlink', (path) => this.debouncedChange(path));
    if (this.opts.onError) this.watcher.on('error', this.opts.onError);
    await new Promise<void>((resolve) => {
      if (this.watcher) this.watcher.on('ready', () => resolve());
    });
  }

  async stop(): Promise<void> {
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}