import { describe, expect, it } from 'vitest';
import { actionsLight, actionsReport, actionsStory, fixCheckPrompt, publicChecks, safeActionsRef, workflowNames } from '../github-actions.mjs';

describe('GitHub Actions light', () => {
  it('keeps only real workflow names and a safe git ref', () => {
    expect(workflowNames(['ci.yml', '../secret.yml', 'build.yaml', 'notes.txt'])).toEqual(['ci.yml', 'build.yaml']);
    expect(safeActionsRef('feature/login')).toBe('feature/login');
    expect(safeActionsRef('../main')).toBe('');
  });

  it('turns GitHub checks into one light and drops anything that is not a public name', () => {
    const checks = publicChecks({ check_runs: [
      { name: 'test', status: 'completed', conclusion: 'success', html_url: 'https://github.com/acme/app/runs/1' },
      { name: 'secret log', status: 'completed', conclusion: 'failure', html_url: 'http://evil.example/run', output: { text: 'token' } }
    ]});
    expect(checks[1]).toEqual({ name: 'secret log', status: 'completed', conclusion: 'failure', url: '' });
    expect(JSON.stringify(checks)).not.toContain('token');
    expect(actionsLight(checks)).toBe('red');
    expect(actionsLight([{ status: 'in_progress', conclusion: '' }])).toBe('yellow');
    expect(actionsLight([{ status: 'completed', conclusion: 'success' }])).toBe('green');
    expect(actionsLight([])).toBe('none');
    expect(actionsStory(checks, 'red').es).toContain('secret log');
    expect(actionsStory([{ name: 'build', status: 'in_progress' }], 'yellow').en).toContain('build');
  });

  it('asks GitHub and says which check did not pass', async () => {
    const report = await actionsReport({
      project: { githubRepo: 'acme/app', repoPath: '' },
      requestedRef: 'main',
      githubRequest: async () => ({ check_runs: [{ name: 'tests', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/acme/app/runs/2' }] })
    });
    expect(report.light).toBe('red');
    expect(report.story.es).toBe('La luz de GitHub está roja. “tests” no pasó.');
    expect(report.fixPrompt).toContain('tests');
    expect(fixCheckPrompt({ name: 'tests' }, 'main')).toContain('on main');
    const offline = await actionsReport({
      project: { githubRepo: 'acme/app' },
      githubRequest: async () => { throw new Error('nope'); }
    });
    expect(offline.light).toBe('offline');
    expect(offline.story.es).toContain('no pudo preguntarle');
  });
});
