import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const WAITING = new Set(['queued', 'in_progress', 'pending', 'waiting', 'requested']);
const FAILED = new Set(['failure', 'cancelled', 'timed_out', 'startup_failure', 'action_required']);
const PASSED = new Set(['success', 'skipped', 'neutral']);

export function workflowNames(names) {
  return [...new Set((Array.isArray(names) ? names : []).filter(name => typeof name === 'string' && /^[\w.-]+\.ya?ml$/i.test(name)))].slice(0, 30);
}

export function localWorkflowNames(repoPath) {
  if (!repoPath) return [];
  const directory = join(repoPath, '.github', 'workflows');
  try {
    const info = lstatSync(directory);
    if (!info.isDirectory() || info.isSymbolicLink()) return [];
    return workflowNames(readdirSync(directory));
  } catch { return []; }
}

export function safeActionsRef(value) {
  const ref = String(value || '').trim();
  if (!ref || ref.length > 128 || ref.includes('..') || !/^[A-Za-z0-9._/-]+$/.test(ref)) return '';
  return ref;
}

export function publicChecks(payload) {
  const runs = Array.isArray(payload?.check_runs) ? payload.check_runs : [];
  return runs.slice(0, 20).map(run => {
    const url = typeof run?.html_url === 'string' && run.html_url.startsWith('https://github.com/') ? run.html_url : '';
    return {
      name: String(run?.name || 'check').slice(0, 120),
      status: String(run?.status || ''),
      conclusion: run?.conclusion ? String(run.conclusion) : '',
      url
    };
  });
}

export function actionsLight(checks) {
  const list = Array.isArray(checks) ? checks : [];
  if (!list.length) return 'none';
  if (list.some(check => WAITING.has(String(check.status || '').toLowerCase()))) return 'yellow';
  const conclusions = list.map(check => String(check.conclusion || '').toLowerCase());
  if (conclusions.some(conclusion => FAILED.has(conclusion))) return 'red';
  if (conclusions.every(conclusion => PASSED.has(conclusion))) return 'green';
  return 'yellow';
}
