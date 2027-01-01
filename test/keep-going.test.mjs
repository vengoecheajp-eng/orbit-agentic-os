import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createGateCard } from '../gate-card.mjs';
import { loadLocalSkillBundle } from '../local-skill-folder.mjs';
import { createMemoryPage } from '../memory-page.mjs';

const roots = [];
const memory = createMemoryPage({
  memoryDirectory: '/tmp',
  maxBytes: 1024 * 1024,
  skillFileIdentity: stat => ({ dev: String(stat.dev), ino: String(stat.ino) }),
  sameSkillFileIdentity: (stat, expected) => Boolean(expected) && String(stat.dev) === expected.dev && String(stat.ino) === expected.ino
});

describe('keep going', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('reads a local skill folder and skips a shortcut', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-local-skill-'));
    roots.push(root);
    writeFileSync(join(root, 'SKILL.md'), 'Explain the button.\n');
    mkdirSync(join(root, 'notes'));
    writeFileSync(join(root, 'notes', 'extra.md'), 'More help.\n');
    const bundle = loadLocalSkillBundle(join(root, 'SKILL.md'));
    expect(bundle.files.map(file => file.path).sort()).toEqual(['SKILL.md', 'notes/extra.md']);
    expect(bundle.content).toContain('Explain the button.');
  });

  it('keeps project memory inside its folder', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-memory-'));
    roots.push(root);
    const page = createMemoryPage({
      memoryDirectory: root,
      maxBytes: 1024,
      skillFileIdentity: stat => ({ dev: String(stat.dev), ino: String(stat.ino) }),
      sameSkillFileIdentity: (stat, expected) => Boolean(expected) && String(stat.dev) === expected.dev && String(stat.ino) === expected.ino
    });
    const file = page.getProjectMemoryPath({ id: 'alpha' });
    expect(file).toBe(join(root, 'alpha.md'));
    expect(() => page.getProjectMemoryPath({ id: '../alpha' })).toThrow(/not safe/);
    writeFileSync(file, 'Remember the login.\n');
    expect(page.readProjectMemoryFile(file).content).toBe('Remember the login.\n');
  });

  it('copies the gate result onto the pipeline card', () => {
    const saved = [];
    const card = createGateCard({ saveRun: run => saved.push(run.id) });
    const run = {
      id: 'run-1',
      pipeline: true,
      gateStatus: 'verified_ready',
      gateMessage: 'ok',
      changedFiles: ['a.js'],
      pipelineStages: [{ id: 'audit' }],
      gateChecks: { build: 'passed', tests: 'passed', checks: [{ directory: '.', kind: 'test', command: 'npm test', status: 'passed' }] },
      orbitInstallDirs: ['node_modules'],
      gateArtifacts: ['node_modules']
    };
    expect(card.verificationExcludedPaths(run)).toEqual(['node_modules']);
    expect(card.completionGatePolicy(run).tests).toBe('passed');
    card.recordPipelineGateOutcome(run, { state: 'ready' });
    expect(run.pipelineStages[0].status).toBe('completed');
    expect(run.result).toContain('1 file changed');
    expect(saved).toEqual(['run-1']);
  });
});
