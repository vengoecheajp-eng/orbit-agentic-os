import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { createHelperPick } from '../helper-pick.mjs';
import { createStatusPhoto } from '../status-photo.mjs';
import { commandExists, isGitRepo } from '../tool-check.mjs';

const roots = [];
const sha256 = text => createHash('sha256').update(text).digest('hex');

describe('keep going six', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('lists a changed file and hashes a normal note', () => {
    const root = mkdtempSync(join(tmpdir(), 'orbit-status-'));
    roots.push(root);
    spawnSync('git', ['init', '-q'], { cwd: root });
    writeFileSync(join(root, 'notes.txt'), 'hola\n');
    const photo = createStatusPhoto({
      mergeGit: (directory, args) => spawnSync('git', ['-C', directory, ...args], { encoding: 'utf8' }),
      resolveSafeGitContext: () => ({ workTree: root }),
      sha256,
      maxBytes: 1024
    });
    const changed = photo.changedFiles(root);
    expect(changed).toContain('notes.txt');
    expect(photo.boundedFileHash(join(root, 'notes.txt'))).toHaveLength(64);
  });

  it('knows node is a command and a folder is not a git project', () => {
    expect(commandExists('node')).toBe(true);
    expect(commandExists('orbit-not-a-real-command')).toBe(false);
    const root = mkdtempSync(join(tmpdir(), 'orbit-not-git-'));
    roots.push(root);
    expect(isGitRepo(root)).toBe(false);
  });

  it('picks a helper that is switched on', () => {
    const pick = createHelperPick({
      codexSession: () => false,
      claudeSession: () => true,
      localModels: () => [],
      readProviderSettings: () => ({ claude: true, gemini: false, xai: false, deepseek: false })
    });
    expect(pick.chooseCoderProvider()).toBe('claude');
    expect(pick.choosePlannerProvider()).toBe('claude');
  });
});
