import { describe, it, expect } from 'vitest';
import { createEventBus } from '../src/core/eventBus.js';
import type { BuildEvent } from '../src/core/types.js';

describe('eventBus', () => {
  it('publishes events to subscribers by type', () => {
    const bus = createEventBus();
    const received: BuildEvent[] = [];
    bus.subscribe('layer-start', (e) => received.push(e));
    bus.publish({ type: 'layer-start', timestamp: 1, command: 'RUN x' });
    bus.publish({ type: 'layer-end', timestamp: 2 });
    expect(received).toHaveLength(1);
    expect(received[0].type).toBe('layer-start');
    bus.close();
  });

  it('wildcard receives all events', () => {
    const bus = createEventBus();
    const received: BuildEvent[] = [];
    bus.subscribe('*', (e) => received.push(e));
    bus.publish({ type: 'layer-start', timestamp: 1 });
    bus.publish({ type: 'build-end', timestamp: 2 });
    expect(received).toHaveLength(2);
    bus.close();
  });

  it('unsubscribe stops delivery', () => {
    const bus = createEventBus();
    const received: BuildEvent[] = [];
    const unsub = bus.subscribe('layer-end', (e) => received.push(e));
    bus.publish({ type: 'layer-end', timestamp: 1 });
    unsub();
    bus.publish({ type: 'layer-end', timestamp: 2 });
    expect(received).toHaveLength(1);
    bus.close();
  });
});