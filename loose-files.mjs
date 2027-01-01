import { spawnSync } from 'node:child_process';

export function createLooseFiles({ restrictedExecutionEnv }) {
  function untrackedPaths(directory) {
    const result = spawnSync('git', [
      '--no-replace-objects',
      '-c', 'core.hooksPath=/dev/null',
      '-c', 'core.fsmonitor=false',
      '-c', 'core.untrackedCache=false',
      '-C', directory,
      'ls-files', '--others', '--exclude-standard', '-z'
    ], {
      encoding: null,
      maxBuffer: 64 * 1024 * 1024,
      env: { ...restrictedExecutionEnv(), GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' }
    });
    if (result.status !== 0) throw new Error(Buffer.from(result.stderr || '').toString('utf8').trim() || 'Could not inspect build artifacts safely.');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const paths = new Set();
    let start = 0;
    const output = Buffer.from(result.stdout || '');
    for (let index = 0; index < output.length; index += 1) {
      if (output[index] !== 0) continue;
      if (index > start) paths.add(decoder.decode(output.subarray(start, index)));
      start = index + 1;
    }
    if (start < output.length) paths.add(decoder.decode(output.subarray(start)));
    return paths;
  }
  return { untrackedPaths };
}
