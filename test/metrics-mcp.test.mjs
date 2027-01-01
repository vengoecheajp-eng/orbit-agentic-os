import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { describe, expect, it } from 'vitest';
import { runMetrics } from '../run-metrics.mjs';
import { startIsolatedOrbit } from './isolated-server.mjs';

describe('model metrics', () => {
  it('counts outcomes of code runs and rates only finished ones', () => {
    const run = (status, extra = {}) => ({ provider: 'local', model: 'm', executionMode: 'code', status, ...extra });
    const [group] = runMetrics([run('merged'), run('discarded'), run('awaiting_review'), run('merged', { executionMode: 'plan' })]);
    expect(group).toMatchObject({ runs: 3, finished: 2, accepted: 1, discarded: 1, failed: 0, acceptanceRate: 0.5 });
  });
});

describe('Orbit MCP server', () => {
  it('lists read-only tools and answers from a running Orbit without repository paths', async () => {
    const orbit = await startIsolatedOrbit();
    const child = spawn(process.execPath, ['scripts/orbit-mcp.mjs'], { env: { PATH: process.env.PATH, ORBIT_PORT: new URL(orbit.base).port } });
    const lines = createInterface({ input: child.stdout });
    const ask = async (id, method, params) => {
      const answer = once(lines, 'line');
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      return JSON.parse((await answer)[0]);
    };
    try {
      const listed = await ask(1, 'tools/list');
      expect(listed.result.tools.map(tool => tool.name)).toEqual(['orbit_list_projects', 'orbit_list_runs', 'orbit_model_metrics']);
      const projects = await ask(2, 'tools/call', { name: 'orbit_list_projects' });
      expect(projects.result.isError).toBeUndefined();
      expect(projects.result.content[0].text).not.toContain('repoPath');
      const metrics = await ask(3, 'tools/call', { name: 'orbit_model_metrics' });
      expect(JSON.parse(metrics.result.content[0].text)).toEqual([]);
    } finally {
      child.kill();
      await orbit.stop();
    }
  }, 30000);
});
