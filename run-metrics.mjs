// Outcomes per provider, model and skill, computed from stored run records.
// It reports counts and rates only: no prompts, paths, logs or diffs.
const ACCEPTED = new Set(['merged', 'merged_pending_refresh']);
const FINISHED = new Set([...ACCEPTED, 'discarded', 'failed', 'cancelled']);

export function runMetrics(runs = []) {
  const groups = new Map();
  for (const run of runs) {
    if (!run?.provider || run.executionMode !== 'code') continue;
    const key = JSON.stringify([run.provider, run.model || '', run.skillId || '']);
    const group = groups.get(key) || { provider: run.provider, model: run.model || null, skillId: run.skillId || null, runs: 0, finished: 0, accepted: 0, discarded: 0, failed: 0, cancelled: 0 };
    group.runs += 1;
    if (FINISHED.has(run.status)) group.finished += 1;
    if (ACCEPTED.has(run.status)) group.accepted += 1;
    else if (Object.hasOwn(group, run.status) && FINISHED.has(run.status)) group[run.status] += 1;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(group => ({ ...group, acceptanceRate: group.finished ? Number((group.accepted / group.finished).toFixed(3)) : null }))
    .sort((a, b) => b.runs - a.runs);
}
