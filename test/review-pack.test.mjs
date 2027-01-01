import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { editableSourcePath } from '../workspace-patch.mjs';
import { readRepositoryFile } from '../repository-file.mjs';
import { createReviewPack } from '../review-pack.mjs';

const roots = [];
const git = (cwd, args) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
};
const packFor = () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-review-pack-'));
  roots.push(root);
  return { root, pack: createReviewPack({ dataDirectory: join(root, 'data'), readRepositoryFile, editableSourcePath }) };
};

describe('review pack', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('writes a small patch and the same fingerprint in any order', () => {
    const { pack } = packFor();
    const patch = pack.capturedReviewPatch('src/app.js', { content: 'one\ntwo\n', mode: '100644' }, { content: 'one\nthree\n', mode: '100644' });
    expect(patch).toContain('-two');
    expect(patch).toContain('+three');
    const left = { path: 'a.js', before: { mode: '100644', content: 'a' }, after: { mode: '100644', content: 'b' } };
    const right = { path: 'b.js', before: null, after: { mode: '100644', content: 'c' } };
    expect(pack.reviewEvidenceIdentity([left, right])).toBe(pack.reviewEvidenceIdentity([right, left]));
  });

  it('lists a changed file without running repository commands', () => {
    const { root, pack } = packFor();
    const repo = join(root, 'repo');
    mkdirSync(repo);
    git(repo, ['init', '-q']);
    git(repo, ['config', 'user.email', 'test@example.com']);
    git(repo, ['config', 'user.name', 'Test']);
    writeFileSync(join(repo, 'notes.txt'), 'before\n');
    git(repo, ['add', 'notes.txt']);
    git(repo, ['-c', 'commit.gpgsign=false', 'commit', '-qm', 'start']);
    const base = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).stdout.trim();
    writeFileSync(join(repo, 'notes.txt'), 'after\n');
    const status = pack.reviewStatus(repo, base);
    expect(status.entries.map(entry => entry.path)).toContain('notes.txt');
    expect(status.invalidPathCount).toBe(0);
    expect(pack.resolveReviewBase(repo, base)).toBe(base);
  });
});
