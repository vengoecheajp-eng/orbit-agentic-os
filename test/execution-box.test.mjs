import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { createExecutionBox } from '../execution-box.mjs';

const roots = [];
const boxFor = () => {
  const root = mkdtempSync(join(tmpdir(), 'orbit-execution-box-'));
  roots.push(root);
  return { root, box: createExecutionBox({ executionHome: join(root, 'home') }) };
};
const git = (cwd, args) => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout);
};

describe('execution box', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  it('keeps secrets out and drops a proxy password', () => {
    const previous = {
      ORBIT_SECRET: process.env.ORBIT_SECRET,
      HTTPS_PROXY: process.env.HTTPS_PROXY,
      OPENAI_API_KEY: process.env.OPENAI_API_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY
    };
    process.env.ORBIT_SECRET = 'do-not-copy';
    process.env.HTTPS_PROXY = 'https://user:secret@proxy.example';
    process.env.OPENAI_API_KEY = 'openai-key';
    process.env.ANTHROPIC_API_KEY = 'anthropic-key';
    try {
      const { root, box } = boxFor();
      const env = box.restrictedExecutionEnv();
      expect(env.HOME).toBe(join(root, 'home'));
      expect(env.ORBIT_SECRET).toBeUndefined();
      expect(env.OPENAI_API_KEY).toBeUndefined();
      const codex = box.providerCliExecutionEnv('codex');
      expect(codex.OPENAI_API_KEY).toBe('openai-key');
      expect(codex.ANTHROPIC_API_KEY).toBeUndefined();
      expect(codex.HTTPS_PROXY).toBeUndefined();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('reads a plain repository and refuses a filter that can run a command', () => {
    const { root, box } = boxFor();
    const repo = join(root, 'repo');
    mkdirSync(repo);
    git(repo, ['init', '-q']);
    git(repo, ['config', 'user.email', 'test@example.com']);
    git(repo, ['config', 'user.name', 'Test']);
    writeFileSync(join(repo, 'notes.txt'), 'hola\n');
    git(repo, ['add', 'notes.txt']);
    git(repo, ['-c', 'commit.gpgsign=false', 'commit', '-qm', 'start']);
    const context = box.resolveSafeGitContext(repo);
    expect(context.workTree).toBe(repo);
    expect(box.repositoryGitPolicyViolations(repo)).toEqual([]);
    const head = box.mergeGit(repo, ['rev-parse', 'HEAD'], { gitContext: context });
    expect(head.status).toBe(0);
    git(repo, ['config', 'filter.secret.clean', 'cat']);
    expect(box.repositoryGitPolicyViolations(repo).map(item => item.key)).toContain('filter.secret.clean');
  });
});
