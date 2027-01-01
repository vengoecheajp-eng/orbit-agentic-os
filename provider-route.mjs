export function isSimpleLocalTask(prompt) {
  const text = String(prompt || '').trim();
  if (text.length > 360) return false;
  if (/architecture|migration|security|auth|database|schema|refactor|integration|deploy|production|api|payment/i.test(text)) return false;
  return /change|adjust|fix|text|color|style|button|label|copy|typo|link|spacing|padding/i.test(text);
}

export function routeByPrompt(prompt, available = []) {
  const ready = Array.isArray(available) ? available : [];
  const local = ready.find(item => item.id === 'local');
  if (!ready.length) return { provider: 'local', reason: 'Connect a provider to continue.' };
  if (isSimpleLocalTask(prompt) && local) return { provider: 'local', reason: 'Short, low-risk change: runs locally in a secure worktree.' };
  if (/summary|summarize|classify|extract|triage|prioritize|organize|synthesize|brief|task list/i.test(prompt) && local) {
    return { provider: 'local', reason: 'Fast analysis or summary task: kept private with zero token cost.' };
  }
  if (/architecture|security|migration|audit|review|investigate|strategy|decision/i.test(prompt) && ready.some(item => item.id === 'claude')) {
    return { provider: 'claude', reason: 'Analysis or review task requiring deeper reasoning.' };
  }
  if (/research|compare|market|competitor|current|latest|sources/i.test(prompt) && ready.some(item => item.id === 'xai')) {
    return { provider: 'xai', reason: 'Research-oriented task routed to configured xAI Grok planning mode.' };
  }
  return { provider: ready.find(item => item.id === 'codex')?.id || local?.id || ready[0].id, reason: 'Available implementation provider; your selected model remains under your control.' };
}

export function chooseProvider(prompt, requested, available = []) {
  if (requested && requested !== 'auto') return { provider: requested, reason: 'Provider chosen manually.' };
  const ready = Array.isArray(available) ? available : [];
  const route = routeByPrompt(prompt, ready);
  if (ready.some(item => item.id === route.provider)) return route;
  const fallback = ready.find(item => item.mode === 'write') || ready[0];
  return fallback ? { provider: fallback.id, reason: `${route.reason} ${route.provider} is not connected, so ${fallback.label} was used.` } : route;
}
