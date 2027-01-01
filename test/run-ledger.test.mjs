import { describe, expect, it } from 'vitest';
import { costStory, interruptDecision, plainRoute } from '../run-ledger.mjs';

describe('run ledger', () => {
  it('does not invent a cloud bill for local or subscription helpers', () => {
    expect(costStory({ provider: 'local', usage: { total_tokens: 40 } })).toEqual({ kind: 'local', usd: 0 });
    expect(costStory({ provider: 'codex' })).toEqual({ kind: 'plan', usd: 0 });
    expect(costStory({ provider: 'deepseek', estimatedCostUsd: 0.02 })).toEqual({ kind: 'metered', usd: 0.02 });
    expect(costStory({ provider: 'xai', usage: { total_tokens: 12 } }).kind).toBe('unpriced');
  });

  it('says when a helper was picked for a small task', () => {
    expect(plainRoute({ provider: 'local', routeReason: 'Short, low-risk change: runs locally.' })).toBe('small');
    expect(plainRoute({ provider: 'claude', routeReason: 'Provider chosen manually.' })).toBe('chosen');
  });

  it('marks a cut-off run as continuable, and leaves a live one alone', () => {
    expect(interruptDecision({ status: 'running' })).toMatchObject({ interrupted: true, status: 'failed' });
    expect(interruptDecision({ status: 'running' }, true)).toBeNull();
    expect(interruptDecision({ status: 'merged' })).toBeNull();
    expect(interruptDecision({ status: 'running', terminationUncertain: true })).toBeNull();
  });
});
