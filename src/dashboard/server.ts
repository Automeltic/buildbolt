import http from 'node:http';
import express from 'express';
import { WebSocketServer } from 'ws';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { pathExists } from '../core/util.js';
import type { BuildBoltDb } from '../db/buildBoltDb.js';
import type { CacheManager } from '../core/cacheManager.js';
import type { EventBus } from '../core/eventBus.js';
import type { BuildEvent } from '../core/types.js';

export interface DashboardServerOptions {
  port: number;
  host: string;
  db: BuildBoltDb;
  cache: CacheManager;
  eventBus: EventBus;
}

export interface DashboardServer {
  close(): void;
  httpServer: http.Server;
}

export async function startDashboardServer(opts: DashboardServerOptions): Promise<DashboardServer> {
  const app = express();
  app.use(express.json());

  // REST: builds
  app.get('/api/v1/builds', (_req, res) => {
    const builds = opts.db.listBuilds(50);
    res.json({ total: builds.length, builds });
  });

  app.get('/api/v1/builds/:id', (req, res) => {
    const build = opts.db.getBuild(req.params.id);
    if (!build) return res.status(404).json({ error: 'build not found' });
    const layers = opts.db.listLayers(req.params.id);
    res.json({ build, layers });
  });

  // REST: cache
  app.get('/api/v1/cache/stats', async (_req, res) => {
    const stats = await opts.cache.stats();
    res.json(stats);
  });

  app.delete('/api/v1/cache', async (req, res) => {
    if (req.query.hash && typeof req.query.hash === 'string') {
      await opts.cache.delete(req.query.hash);
    } else {
      await opts.cache.clear();
    }
    res.json({ cleared: true });
  });

  // REST: config
  app.get('/api/v1/config', (req, res) => {
    const projectPath = (req.query.projectPath as string) ?? process.cwd();
    const cfg = opts.db.getConfig(projectPath);
    res.json(cfg ?? { projectPath });
  });

  app.put('/api/v1/config', (req, res) => {
    const projectPath = (req.body.projectPath as string) ?? process.cwd();
    opts.db.saveConfig(projectPath, req.body);
    res.json({ saved: true });
  });

  // Serve dashboard web UI (static) if built
  const webDir = await resolveWebDir();
  if (webDir && await pathExists(join(webDir, 'index.html'))) {
    app.use(express.static(webDir));
    app.get('*', async (_req, res) => {
      res.sendFile(join(webDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.type('html').send(fallbackHtml());
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '', `http://${req.headers.host}`);
    const m = url.pathname.match(/^\/api\/v1\/builds\/([^/]+)\/events$/);
    if (m) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, m[1]);
      });
    } else if (url.pathname === '/api/v1/events') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req, '*');
      });
    } else {
      socket.destroy();
    }
  });

  wss.on('connection', (ws, _req, buildId) => {
    const handler = (event: BuildEvent) => {
      if (buildId === '*' || event.buildId === buildId) {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(event));
      }
    };
    const unsubscribe = opts.eventBus.subscribe('*', handler);
    ws.on('close', () => {
      unsubscribe();
    });
  });

  await new Promise<void>((resolve) => httpServer.listen(opts.port, opts.host, resolve));

  return {
    httpServer,
    close() {
      wss.close();
      httpServer.close();
    }
  };
}

async function resolveWebDir(): Promise<string | null> {
  const here = fileURLToPath(import.meta.url);
  const candidates = [
    join(here, '..', '..', '..', 'dashboard-web', 'dist'),
    join(here, '..', '..', 'dashboard-web', 'dist'),
    join(process.cwd(), 'dashboard-web', 'dist')
  ];
  for (const c of candidates) {
    if (await pathExists(join(c, 'index.html'))) return c;
  }
  return null;
}

function fallbackHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>BuildBolt Dashboard</title>
<style>body{font-family:system-ui,sans-serif;background:#0b1020;color:#cdd5e4;margin:2rem}
h1{color:#5ad1ff}code{background:#1a2234;padding:2px 6px;border-radius:4px}</style></head>
<body><h1>BuildBolt Dashboard</h1>
<p>The REST + WebSocket API is running. The web UI bundle was not found.</p>
<p>Endpoints:</p>
<ul>
<li><code>GET /api/v1/builds</code></li>
<li><code>GET /api/v1/builds/:id</code></li>
<li><code>WS /api/v1/builds/:id/events</code></li>
<li><code>WS /api/v1/events</code></li>
<li><code>GET /api/v1/cache/stats</code></li>
<li><code>DELETE /api/v1/cache?hash=...</code></li>
<li><code>GET/PUT /api/v1/config</code></li>
</ul></body></html>`;
}