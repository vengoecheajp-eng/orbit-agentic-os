import { describe, expect, it } from 'vitest';
import { createMergePicture } from '../merge-picture.mjs';
import { createPromptCard, parseLocalJson } from '../prompt-card.mjs';
import { strictRunId } from '../run-id.mjs';

describe('keep going three', () => {
  it('accepts a plain run id and refuses one that tries to escape', () => {
    expect(strictRunId('run-123')).toBe('run-123');
    expect(strictRunId('../secret')).toBeNull();
    expect(strictRunId('')).toBeNull();
  });

  it('says two pictures match only when the tree, the list, and the memory match', () => {
    const picture = createMergePicture({
      boundedFileHash: () => 'memory',
      mergeGit: () => ({ status: 0, stdout: 'a'.repeat(40) + '\n' }),
      repositoryStatusSnapshot: () => ({ hash: 'status', records: [] }),
      resolveSafeGitContext: () => ({ workTree: '/repo' })
    });
    const first = picture.repositoryMergeSnapshot('/repo', { workTree: '/repo' });
    expect(picture.mergeSnapshotMatches('/repo', first, { workTree: '/repo' }).ok).toBe(true);
    expect(picture.sameGitContextIdentity(
      { workTree: '/repo', gitDir: '/git', commonDir: '/git', workTreeDev: 1, workTreeIno: 2, gitDirDev: 1, gitDirIno: 3 },
      { workTree: '/repo', gitDir: '/git', commonDir: '/git', workTreeDev: 1, workTreeIno: 2, gitDirDev: 1, gitDirIno: 3 }
    )).toBe(true);
    expect(picture.sameGitContextIdentity({ workTree: '/repo' }, { workTree: '/other' })).toBe(false);
  });

  it('writes the same instruction card and reads a JSON answer', () => {
    const card = createPromptCard({
      getProjectMemoryContext: () => 'Memory: be careful.',
      skillInstructions: () => ''
    });
    const prompt = card.buildPrompt({ name: 'Toy' }, 'paint the button', 'task-1');
    expect(prompt).toContain('Toy');
    expect(prompt).toContain('paint the button');
    expect(prompt).toContain('Do not install packages');
    expect(prompt).toContain('Orbit execution ID: task-1');
    expect(parseLocalJson('here ```json\n{"ok":true}\n```')).toEqual({ ok: true });
    expect(parseLocalJson('no json')).toBeNull();
  });
});
