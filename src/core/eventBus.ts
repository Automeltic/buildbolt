import { EventEmitter } from 'node:events';
import type { BuildEvent, EventType } from './types.js';

export interface EventBus {
  publish(event: BuildEvent): void;
  subscribe(type: EventType | '*', handler: (event: BuildEvent) => void): () => void;
  close(): void;
}

export function createEventBus(): EventBus {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);

  return {
    publish(event) {
      emitter.emit('*', event);
      emitter.emit(event.type, event);
    },
    subscribe(type, handler) {
      emitter.on(type, handler);
      return () => emitter.off(type, handler);
    },
    close() {
      emitter.removeAllListeners();
    }
  };
}