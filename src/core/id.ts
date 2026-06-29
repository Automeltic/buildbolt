import { randomUUID } from 'node:crypto';

export function createId(): string {
  try {
    return randomUUID();
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}