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

export function actionsStory(checks, light) {
  const list = Array.isArray(checks) ? checks : [];
  const nameOf = check => String(check?.name || 'a check').slice(0, 80);
  if (light === 'red') {
    const failed = list.find(check => FAILED.has(String(check.conclusion || '').toLowerCase()));
    if (failed) return {
      en: `GitHub’s light is red. “${nameOf(failed)}” did not pass.`,
      es: `La luz de GitHub está roja. “${nameOf(failed)}” no pasó.`
    };
  }
  if (light === 'yellow') {
    const waiting = list.find(check => WAITING.has(String(check.status || '').toLowerCase()));
    if (waiting) return {
      en: `GitHub is still checking “${nameOf(waiting)}”.`,
      es: `GitHub todavía está revisando “${nameOf(waiting)}”.`
    };
  }
  const plain = {
    green: ['GitHub’s light is green. Its checks passed.', 'La luz de GitHub está verde. Sus pruebas pasaron.'],
    yellow: ['GitHub is still checking.', 'GitHub todavía está revisando.'],
    none: ['GitHub has no checks for this yet.', 'GitHub todavía no tiene pruebas de esto.'],
    offline: ['Orbit could not ask GitHub. The checks on this computer still count.', 'Orbit no pudo preguntarle a GitHub. Las pruebas de esta computadora siguen contando.']
  };
  const pair = plain[light];
  return pair ? { en: pair[0], es: pair[1] } : null;
}

export function fixCheckPrompt(check, ref = '') {
  const name = String(check?.name || 'the failed check').replace(/[\r\n]/g, ' ').slice(0, 80);
  const where = ref ? ` on ${String(ref).slice(0, 80)}` : '';
  return `GitHub check "${name}" failed${where}. Inspect the project, fix only the cause of that check, and run the relevant tests. Do not change unrelated files. Leave the real project untouched until the checks pass.`;
}

export async function actionsReport({ project, requestedRef, githubRequest }) {
  const workflows = localWorkflowNames(project?.repoPath);
  if (!project?.githubRepo) return { linked: false, workflows, light: 'none', checks: [], story: null };
  const [owner, repo] = project.githubRepo.split('/');
  const requested = safeActionsRef(requestedRef);
  try {
    let ref = requested;
    if (!ref) {
      const repository = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`);
      ref = safeActionsRef(repository.default_branch) || 'main';
    }
    const payload = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(ref)}/check-runs?per_page=20`);
    const checks = publicChecks(payload);
    const light = actionsLight(checks);
    const failed = checks.find(check => FAILED.has(String(check.conclusion || '').toLowerCase()));
    return {
      linked: true, repo: project.githubRepo, ref, workflows, light, checks,
      story: actionsStory(checks, light),
      fixPrompt: light === 'red' && failed ? fixCheckPrompt(failed, ref) : null
    };
  } catch {
    return { linked: true, repo: project.githubRepo, workflows, light: 'offline', checks: [], story: actionsStory([], 'offline') };
  }
}
