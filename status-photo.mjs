import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import { parsePorcelainV2Z } from './git-notes.mjs';

export function createStatusPhoto({ mergeGit, resolveSafeGitContext, sha256, maxBytes }) {
  const MAX_PROJECT_MEMORY_BYTES = maxBytes;
  function repositoryStatusSnapshot(directory, context = null) {
    const gitContext = context || resolveSafeGitContext(directory);
    const result = mergeGit(directory, ['status', '--porcelain=v2', '-z', '--untracked-files=all', '--ignore-submodules=none'], {
      gitContext,
      encoding: null,
      maxBuffer: 64 * 1024 * 1024
    });
    if (result.status !== 0 || result.error) throw new Error('Could not inspect repository status safely.');
    const raw = Buffer.from(result.stdout || '');
    return { raw, hash: sha256(raw), records: parsePorcelainV2Z(raw) };
  }
  function changedFiles(directory) {
    if (!directory) return [];
    const snapshot = repositoryStatusSnapshot(directory);
    return [...new Set(snapshot.records
      .filter(record => record.kind !== 'ignored')
      .flatMap(record => [record.originalPath, record.path])
      .filter(Boolean))].slice(0, 50);
  }
  function boundedFileHash(file, maximum = MAX_PROJECT_MEMORY_BYTES) {
    if (!existsSync(file)) return null;
    let descriptor;
    try {
      const entry = lstatSync(file);
      if (!entry.isFile() || entry.isSymbolicLink() || entry.size > maximum) throw new Error('Snapshot file is not a bounded regular file.');
      descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      const before = fstatSync(descriptor);
      const bytes = readFileSync(descriptor);
      const after = fstatSync(descriptor);
      if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs || bytes.length !== after.size) {
        throw new Error('Snapshot file changed while it was read.');
      }
      return sha256(bytes);
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }
  return { boundedFileHash, changedFiles, repositoryStatusSnapshot };
}
