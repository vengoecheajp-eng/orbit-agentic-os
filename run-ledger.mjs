export function costStory(run = {}) {
  const provider = String(run.provider || '');
  if (provider === 'local' || provider === 'ollama') return { kind: 'local', usd: 0 };
  if (provider === 'codex' || provider === 'claude') return { kind: 'plan', usd: 0 };
  const usd = Number(run.estimatedCostUsd);
  if (Number.isFinite(usd) && usd > 0) return { kind: 'metered', usd };
  const tokens = Number(run.usage?.total_tokens) || 0;
  if (tokens > 0) return { kind: 'unpriced', usd: null, tokens };
  return { kind: 'unknown', usd: null };
}

export function plainRoute(run = {}) {
  const reason = String(run.routeReason || '');
  if (/manually|chosen manually/i.test(reason)) return 'chosen';
  if (run.provider === 'local' || /local|short|low-risk|private/i.test(reason)) return 'small';
  if (/stronger|deeper|security|architect|review|analysis/i.test(reason)) return 'careful';
  return 'chosen';
}

export function interruptDecision(run = {}, hasLiveOwner = false) {
  if (hasLiveOwner || run.mergeIntent || run.terminationUncertain) return null;
  if (!['queued', 'running', 'repairing'].includes(run.status)) return null;
  return {
    status: 'failed',
    gateStatus: 'needs_attention',
    interrupted: true,
    error: 'Orbit stopped while this was working. The copy is still here, and you can continue it.'
  };
}
