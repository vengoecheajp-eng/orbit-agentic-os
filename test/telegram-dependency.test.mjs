import { describe, expect, it } from 'vitest';
import { telegramDependencyMessage } from '../telegram-dependency.mjs';

const run = {
  id: 'abcdef1234567890',
  dependencyRequest: {
    hash: 'deadbeef00',
    setupPlans: [{ ecosystem: 'npm', command: ['npm', 'install'], directory: '/work/app' }],
    manifests: [{
      ecosystem: 'npm',
      added: [{ name: 'left-pad', spec: '1.0.0', source: 'registry', lookupId: 'left-pad' }],
      changed: [],
      scripts: []
    }],
    registry: { 'left-pad': { found: false } }
  }
};

describe('telegram dependency note', () => {
  it('asks before installing and warns when a package is not on the public list', () => {
    const note = telegramDependencyMessage(run, { name: 'Demo', repoPath: '/work/app' });
    expect(note).toMatch(/Nothing is installed yet/);
    expect(note).toMatch(/not found on the public registry/);
    expect(note).toMatch(/project root/);
    expect(note).toMatch(/\/approve abcdef12 deadbe(?:\s|$)/);
    expect(note).toMatch(/\/reject abcdef12/);
  });

  it('stops the list after fifteen lines', () => {
    const many = {
      id: 'abcdef1234567890',
      dependencyRequest: {
        hash: 'abc123zzzz',
        manifests: [{
          ecosystem: 'npm',
          added: Array.from({ length: 18 }, (_, index) => ({ name: `pkg-${index}`, spec: '1.0.0', source: 'registry' })),
          changed: [],
          scripts: []
        }]
      }
    };
    expect(telegramDependencyMessage(many, { name: 'Demo', repoPath: '/work' })).toMatch(/3 more/);
  });
});
