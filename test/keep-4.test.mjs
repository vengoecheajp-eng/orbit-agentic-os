import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { validStoredHeadRef } from '../head-ref.mjs';
import { createLooseFiles } from '../loose-files.mjs';
import { createMergePhoto } from '../merge-photo.mjs';
import { createExecutionBox } from '../execution-box.mjs';

const roots = [];
const git = (cwd, args) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
};

describe('keep going four', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('skips a dependency folder and keeps a real file in the photo', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-photo-'));
    roots.push(root);
    const photo = createMergePhoto({
      dataDirectory: root,
      reviewStatus: () => ({ invalidPathCount: 0, entries: [{ path: 'src/app.js', originalPath: null }, { path: 'node_modules/left-pad/index.js', originalPath: null }] }),
      reviewGit: (_directory, args) => {
        if (args[0] === 'read-tree') return { status: 0, stdout: '' };
        if (args[0] === 'hash-object') return { status: 0, stdout: 'a'.repeat(40) + '\n' };
        if (args[0] === 'update-index') return { status: 0, stdout: '' };
        if (args[0] === 'write-tree') return { status: 0, stdout: 'b'.repeat(40) + '\n' };
        return { status: 1, stdout: '' };
      }
    });
    mkdirSync(join(root, 'src'), { recursive: true });
    writeFileSync(join(root, 'src', 'app.js'), 'console.log(1)\n');
    const taken = photo.snapshotWorktreeTree(root, 'c'.repeat(40));
    expect(taken.paths).toEqual(['src/app.js']);
    expect(photo.mergePathExcluded('node_modules/left-pad/index.js', [])).toBe(true);
  });

  it('accepts a normal branch name and refuses a tricky one', () => {
    expect(validStoredHeadRef('refs/heads/main')).toBe(true);
    expect(validStoredHeadRef('refs/heads/../main')).toBe(false);
    expect(validStoredHeadRef('main')).toBe(false);
  });

  it('lists a new file that Git is not tracking yet', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-loose-'));
    roots.push(root);
    git(root, ['init', '-q']);
    writeFileSync(join(root, 'notes.txt'), 'hola\n');
    const loose = createLooseFiles({ restrictedExecutionEnv: createExecutionBox({ executionHome: root }).restrictedExecutionEnv });
    expect([...loose.untrackedPaths(root)]).toContain('notes.txt');
  });
});
