import { describe, expect, it } from 'vitest';
import { buildTaskGraph, claimConflict, claimHolders, normalizeClaimPaths, taskReadiness } from '../task-graph.mjs';

const tasks = [
  ['Write the schema', 'Today', true],
  ['Add the API', 'Today', false, '', '', ['Write the schema']],
  ['Add the screen', 'Today', false, '', '', ['Add the API']],
  ['Loop', 'Today', false, '', '', ['Also a loop']],
  ['Also a loop', 'Today', false, '', '', ['Loop']]
];

describe('task graph', () => {
  it('keeps a task blocked until its dependencies are done', () => {
    const graph = buildTaskGraph(tasks);
    expect(graph.ready).toEqual([1]);
    expect(taskReadiness(tasks, 2)).toMatchObject({ ok: false, waitingOn: ['Add the API'] });
    const done = tasks.map((task, index) => index === 1 ? [task[0], task[1], true, task[3], task[4], task[5]] : task);
    expect(taskReadiness(done, 2).ok).toBe(true);
  });

  it('does not treat a cycle as ready', () => {
    expect(buildTaskGraph(tasks).nodes[3].cycle).toBe(true);
    expect(taskReadiness(tasks, 3).ok).toBe(false);
  });
});

describe('atomic claims', () => {
  it('rejects paths that leave the repository', () => {
    expect(normalizeClaimPaths(['src/app.js', 'src/app.js'])).toEqual(['src/app.js']);
    expect(() => normalizeClaimPaths(['../secret'])).toThrow('inside the repository');
  });

  it('lets one run own a file and a task until it leaves the active set', () => {
    const runs = [
      { id: 'run-a', status: 'awaiting_review', claim: { paths: ['src/app.js'], taskKey: 'task:1' }, parallelPeers: [] },
      { id: 'run-b', status: 'failed', claim: { paths: ['src/app.js'], taskKey: 'task:1' } }
    ];
    const holders = claimHolders(runs);
    expect(claimConflict(holders, { runId: 'run-c', paths: ['src/app.js'], taskKey: '' })?.runId).toBe('run-a');
    expect(claimConflict(holders, { runId: 'run-c', paths: [], taskKey: 'task:1' })?.taskKey).toBe('task:1');
    expect(claimConflict(holders, { runId: 'run-c', paths: ['src/other.js'], taskKey: 'task:2', peers: ['run-a'] })).toBeNull();
  });
});
