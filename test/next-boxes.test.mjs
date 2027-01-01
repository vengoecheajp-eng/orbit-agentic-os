import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { createAgencyShelf, localSkillFrontmatter } from '../agency-shelf.mjs';
import { createReviewLetter } from '../review-letter.mjs';
import { createReviewPack } from '../review-pack.mjs';
import { readRepositoryFile } from '../repository-file.mjs';
import { editableSourcePath } from '../workspace-patch.mjs';
import { createSkillDrawer } from '../skill-drawer.mjs';

const roots = [];
const git = (cwd, args) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
};

describe('next boxes', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('reads a skill note and lists one from this computer', () => {
    expect(localSkillFrontmatter('---\nname: design-system\ndescription: Pretty screens\n---\nHello')).toEqual({
      name: 'design-system',
      description: 'Pretty screens'
    });
    const root = mkdtempSync(join(tmpdir(), 'orbit-agency-'));
    roots.push(root);
    const folder = join(root, 'design-system');
    mkdirSync(folder);
    writeFileSync(join(folder, 'SKILL.md'), '---\nname: design-system\n---\nDraw a button.\n');
    const shelf = createAgencyShelf({ directories: [root] });
    const found = shelf.agencySkillsCatalog();
    expect(found[0].name).toBe('design-system');
    expect(found[0].recommended).toBe(true);
    expect(shelf.agencySkillSource(found[0].sourceId).path).toBe(found[0].path);
  });

  it('keeps a skill inside its drawer and refuses a bad name', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-drawer-'));
    roots.push(root);
    const drawer = createSkillDrawer({ skillsDirectory: root });
    expect(() => drawer.skillStoragePath('../secret')).toThrow(/Skill ID/);
    const parsed = drawer.parseImportedSkillJson('{"systemPrompt":"Be kind."}', 'helper');
    expect(parsed).toMatchObject({ id: 'helper', name: 'helper', systemPrompt: 'Be kind.' });
    const stamped = drawer.inspectedSkillRecord(parsed);
    expect(stamped.status).toBe('pending_review');
    writeFileSync(drawer.skillStoragePath('helper'), '{"ok":true}\n');
    expect(drawer.readSkillFileSecure(drawer.skillStoragePath('helper')).content).toContain('"ok":true');
  });

  it('writes the review letter for a changed file and blocks an unapproved required review', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-letter-'));
    roots.push(root);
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
    const pack = createReviewPack({ dataDirectory: join(root, 'data'), readRepositoryFile, editableSourcePath });
    const letter = createReviewLetter(pack);
    const evidence = letter.reviewEvidenceForRun({ worktreePath: repo, baseCommit: base, prompt: 'Change the note', branch: 'orbit/test' });
    expect(evidence.files).toContain('notes.txt');
    expect(evidence.diff).toContain('+after');
    expect(letter.requiredReviewEligibility({ review: { mode: 'off' } }).ok).toBe(true);
    expect(letter.requiredReviewEligibility({ review: { mode: 'required' }, worktreePath: repo, baseCommit: base }).ok).toBe(false);
  });
});
