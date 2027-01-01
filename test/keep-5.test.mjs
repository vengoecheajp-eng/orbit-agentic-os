import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createDeskClaims } from '../desk-claims.mjs';
import { deploymentTargetStatus, safeCloudflareProjectName, safeCustomDeploymentCommand, safeDeploymentDirectory } from '../deploy-door.mjs';
import { createSecurityFile } from '../security-file.mjs';

const roots = [];

describe('keep going five', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('keeps a security note in its folder and reads it back', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-security-file-'));
    roots.push(root);
    const file = createSecurityFile({ evidenceDirectory: root });
    const saved = file.writeSecuritySnapshot({ id: 'app-1' }, { repository: { evidenceFingerprint: 'abc' }, runtime: { door: 'closed' } });
    expect(file.readSecuritySnapshot({ id: 'app-1' }).id).toBe(saved.id);
    expect(file.readSecuritySnapshot({ id: 'other' })).toBeNull();
  });

  it('lets one task hold a file and notices a second worker', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-claims-'));
    roots.push(root);
    writeFileSync(join(root, 'busy.json'), JSON.stringify({
      id: 'busy', projectId: 'toy', status: 'running', claim: { paths: ['src/app.js'], taskKey: '' }
    }));
    const desk = createDeskClaims({ runsDirectory: root });
    const next = { id: 'next', projectId: 'toy', executionMode: 'code', status: 'queued' };
    expect(() => desk.reserveRunClaim(next, { tasks: [] }, ['src/app.js'])).toThrow(/already claimed/);
    writeFileSync(join(root, 'next.json'), JSON.stringify({ id: 'next', projectId: 'toy', status: 'running', prompt: 'paint the button' }));
    const collision = desk.detectActiveRunCollisions('toy');
    expect(collision.collisionDetected).toBe(true);
    expect(collision.activeRuns.map(run => run.id).sort()).toEqual(['busy', 'next']);
  });

  it('keeps a deploy inside the project and refuses a sneaky command', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-deploy-'));
    roots.push(root);
    mkdirSync(join(root, 'dist'));
    expect(safeDeploymentDirectory({ repoPath: root }, 'dist').relativeDirectory).toBe('dist');
    expect(() => safeDeploymentDirectory({ repoPath: root }, '../secret')).toThrow(/inside the connected repository/);
    expect(safeCloudflareProjectName('My Toy App', 'fallback')).toBe('my-toy-app');
    expect(safeCustomDeploymentCommand('npm run deploy').executable).toBe('npm');
    expect(() => safeCustomDeploymentCommand('npm run deploy; rm -rf /')).toThrow(/shell operators/);
    expect(deploymentTargetStatus('custom').ready).toBe(true);
  });
});
