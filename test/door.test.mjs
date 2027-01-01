import { describe, expect, it } from 'vitest';
import { handleDoorMessage, safeSnapshot } from '../door.mjs';

describe('read-only door', () => {
  it('shares names and progress, not secrets or instructions', () => {
    const snapshot = safeSnapshot(
      [{ id: 'p1', name: 'Demo', repoPath: '/secret/path', githubRepo: 'acme/private' }],
      [{ id: 'r1', projectName: 'Demo', status: 'running', prompt: 'use token ghp_secretvalue', error: 'token leaked' }]
    );
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain('ghp_secretvalue');
    expect(text).not.toContain('/secret/path');
    expect(text).not.toContain('acme/private');
    expect(snapshot.runs[0]).toMatchObject({ tone: 'watch', step: 1 });
    expect(snapshot.readOnly).toBe(true);
  });

  it('only answers a look, and refuses any other tool', () => {
    const snapshot = safeSnapshot([], []);
    expect(handleDoorMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, snapshot).result.tools.map(tool => tool.name)).toEqual(['orbit_status']);
    expect(handleDoorMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'orbit_status' } }, snapshot).result.isError).toBe(false);
    expect(handleDoorMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'merge' } }, snapshot).error.message).toMatch(/only look/);
    expect(handleDoorMessage({ method: 'notifications/initialized' }, snapshot)).toBeNull();
  });
});
