import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { createDependencyScan } from '../dependency-scan.mjs';
import { createMemoryNote } from '../memory-note.mjs';
import { createPreviewSpot } from '../preview-spot.mjs';

const roots = [];

describe('keep going seven', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('ignores a package folder and reviews an empty dependency list', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-scan-'));
    roots.push(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    writeFileSync(join(root, '.gitignore'), 'node_modules/\n');
    const scan = createDependencyScan({ dependencyFileRecord() { throw new Error('not used'); } });
    expect(scan.gitIgnores(root, 'node_modules')).toBe(true);
    const review = scan.dependencyChangeReview({ worktreePath: root }, []);
    expect(review.items).toEqual([]);
    expect(review.hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('writes a finished task into the project memory', () => {
    let saved = '';
    const note = createMemoryNote({
      MAX_PROJECT_MEMORY_BYTES: 10000,
      atomicReplaceFile: (_file, content) => { saved = content; },
      getProjectMemoryPath: () => '/tmp/PROJECT_MEMORY.md',
      readProjectMemoryRecord: () => ({ content: '## 5. Approved Decisions & Completed Features\n', identity: { dev: '1', ino: '2' } }),
      unsafeProjectMemory: message => Object.assign(new Error(message), { code: 'ORBIT_UNSAFE_PROJECT_MEMORY' })
    });
    note.appendCompletedFeatureToMemory({ id: 'toy' }, { prompt: 'paint the button', provider: 'claude', id: 'abcdef123456' });
    expect(saved).toContain('paint the button');
    expect(saved).toContain('Approved & Merged');
    expect(note.getProjectMemoryContext({ id: 'toy' })).toContain('Project Brain');
  });

  it('finds a free door and notices a shortcut that Git recorded', async () => {
    const runs = mkdtempSync(join(tmpdir(), 'orbit-preview-runs-'));
    roots.push(runs);
    const spot = createPreviewSpot({
      runsDirectory: runs,
      activeProcesses: new Map(),
      reviewGit: () => ({ status: 0, stdout: ':100644 120000 abc\tnode_modules\n' })
    });
    const port = await spot.availablePreviewPort();
    expect(port).toBeGreaterThan(0);
    expect(spot.committedOrbitLinks('/repo', 'main', 'orbit/test')).toEqual(['node_modules']);
  });
});
