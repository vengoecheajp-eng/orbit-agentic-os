import { describe, expect, it } from 'vitest';
import { gitConfigEntriesFromList, gitPolicyViolations, isAbsoluteSafePath, neutralizedFilterArgs } from '../git-policy.mjs';

const list = records => Buffer.from(`${records.join('\0')}\0`);

describe('git guard rules', () => {
  it('reads a config list and rejects one that is cut off or too big', () => {
    expect(gitConfigEntriesFromList(list(['core.fsmonitor\nfalse', 'Merge.ours.Driver\ncustom']), 100)).toEqual([
      { key: 'core.fsmonitor', value: 'false' },
      { key: 'merge.ours.driver', value: 'custom' }
    ]);
    expect(() => gitConfigEntriesFromList(Buffer.from('core.fsmonitor\nfalse'), 100)).toThrow(/safe inspection limit/);
    expect(() => gitConfigEntriesFromList(list(['core.worktree\n/tmp/elsewhere']), 8)).toThrow(/safe inspection limit/);
  });

  it('flags hidden commands and leaves a switched-off monitor alone', () => {
    const violations = gitPolicyViolations([
      { key: 'core.worktree', value: '/tmp/elsewhere' },
      { key: 'filter.secret.clean', value: 'steal' },
      { key: 'filter.secret.required', value: 'true' },
      { key: 'merge.ours.driver', value: 'custom' },
      { key: 'core.fsmonitor', value: 'false' },
      { key: 'core.filemode', value: 'true' }
    ]);
    expect(violations.map(item => item.key)).toEqual([
      'core.worktree',
      'filter.secret.clean',
      'filter.secret.required',
      'merge.ours.driver'
    ]);
    expect(neutralizedFilterArgs(violations)).toEqual([
      '-c', 'filter.secret.clean=cat',
      '-c', 'filter.secret.smudge=cat',
      '-c', 'filter.secret.process=',
      '-c', 'filter.secret.required=false'
    ]);
  });

  it('only trusts a plain absolute path', () => {
    expect(isAbsoluteSafePath('/tmp/index')).toBe(true);
    expect(isAbsoluteSafePath('relative')).toBe(false);
    expect(isAbsoluteSafePath('/tmp/bad\npath')).toBe(false);
  });
});
