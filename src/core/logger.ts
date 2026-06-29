import pino, { type Logger, type LoggerOptions } from 'pino';
import { env } from 'node:process';

export function createLogger(name = 'buildbolt'): Logger {
  const level = env.BUILDBOLT_LOG_LEVEL ?? 'info';
  const isTTY = process.stdout.isTTY;
  const opts: LoggerOptions = { level, name };
  if (isTTY) {
    try {
      const transport = pino.transport({
        target: 'pino-pretty',
        options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname' }
      });
      return pino(opts, transport);
    } catch {
      return pino(opts);
    }
  }
  return pino(opts);
}