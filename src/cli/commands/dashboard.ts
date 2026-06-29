import type { BuildContext } from './buildContext.js';
import { startDashboardServer } from '../dashboard/server.js';
import { envInt, envString } from '../env.js';

export async function dashboardCommand(ctx: BuildContext, flags: Record<string, string | boolean>, _positional: string[]): Promise<number> {
  const port = parseInt(String(flags.port ?? envInt('BUILDBOLT_DASHBOARD_PORT', 3000)), 10);
  const host = String(flags.host ?? envString('BUILDBOLT_DASHBOARD_HOST', '127.0.0.1'));
  const server = await startDashboardServer({ port, host, db: ctx.db, cache: ctx.cache, eventBus: ctx.eventBus });

  process.stdout.write(`\n📊 BuildBolt dashboard running at http://${host}:${port}\n`);
  process.stdout.write(`   WebSocket: ws://${host}:${port}/api/v1/builds/:id/events\n`);
  process.stdout.write(`   Press Ctrl+C to stop.\n\n`);

  const cleanup = () => {
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  return new Promise<number>(() => {
    // long-running
  });
}