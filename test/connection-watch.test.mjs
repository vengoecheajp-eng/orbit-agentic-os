import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnectionWatch } from '../connection-watch.mjs';

const retry = '{"type":"error","message":"Reconnecting... waiting for network (Connection failed: error sending request)"}\n';
const socket = 'ERROR failed to connect to websocket: Connection refused (os error 61), url: ws://127.0.0.1:11434/api/codex/v1/responses\n';

describe('connection watch', () => {
  let lost;
  let watch;
  beforeEach(() => { vi.useFakeTimers(); lost = vi.fn(); watch = createConnectionWatch({ graceMs: 1000, onLost: lost }); });
  afterEach(() => { watch.stop(); vi.useRealTimers(); });

  it('reports the unreachable address once the retries outlast the grace period', () => {
    watch.feed(socket);
    watch.feed(retry);
    watch.feed(retry);
    vi.advanceTimersByTime(1000);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(watch.message).toContain('127.0.0.1:11434');
  });

  it('forgets a short cut once the agent makes progress', () => {
    watch.feed(retry.slice(0, 20));
    watch.feed(retry.slice(20));
    watch.feed('{"type":"item.completed","item":{"type":"agent_message","text":"Done"}}\n');
    vi.advanceTimersByTime(5000);
    expect(lost).not.toHaveBeenCalled();
  });

  it('ignores connector errors that are not agent events', () => {
    watch.feed('ERROR worker quit with fatal: Transport channel closed, when AuthRequired\n');
    vi.advanceTimersByTime(5000);
    expect(lost).not.toHaveBeenCalled();
  });
});
