import { join } from 'node:path';
import { allowedProjectMemoryStatus } from './git-notes.mjs';

export function createMergePicture(tools) {
  const {
    boundedFileHash,
    mergeGit,
    repositoryStatusSnapshot,
    resolveSafeGitContext
  } = tools;
  function repositoryMergeSnapshot(directory, context = null) {
    const gitContext = context || resolveSafeGitContext(directory);
    const status = repositoryStatusSnapshot(directory, gitContext);
    if (!allowedProjectMemoryStatus(status.records)) {
      const error = new Error('The main repository has local changes. Commit, stash, or discard them before approving an Orbit merge.');
      error.code = 'ORBIT_DIRTY_MAIN';
      error.dirtyFiles = status.records.flatMap(record => [record.originalPath, record.path]).filter(Boolean).slice(0, 10);
      throw error;
    }
    // `allowedProjectMemoryStatus` proves the index has no staged entries, so
    // its tree is exactly HEAD's tree. Read that immutable object rather than
    // invoking `write-tree`, which unnecessarily needs an index lock and can
    // turn an otherwise recoverable refresh failure into a pre-merge 500.
    const index = mergeGit(directory, ['rev-parse', '--verify', 'HEAD^{tree}'], { gitContext, maxBuffer: 1024 * 1024 });
    if (index.status !== 0 || !/^[a-f0-9]{40,64}$/i.test(index.stdout.trim())) throw new Error('Could not snapshot the main repository index.');
    return {
      indexTree: index.stdout.trim(),
      statusHash: status.hash,
      projectMemoryHash: status.records.length ? boundedFileHash(join(gitContext.workTree, 'PROJECT_MEMORY.md')) : null
    };
  }
  function mergeSnapshotMatches(directory, expected, context, { indexTree = expected.indexTree } = {}) {
    try {
      const current = repositoryMergeSnapshot(directory, context);
      return {
        ok: current.indexTree === indexTree
          && current.statusHash === expected.statusHash
          && current.projectMemoryHash === expected.projectMemoryHash,
        current
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
  function sameGitContextIdentity(context, stored) {
    return Boolean(stored
      && context.workTree === stored.workTree
      && context.gitDir === stored.gitDir
      && context.commonDir === stored.commonDir
      && context.workTreeDev === stored.workTreeDev
      && context.workTreeIno === stored.workTreeIno
      && context.gitDirDev === stored.gitDirDev
      && context.gitDirIno === stored.gitDirIno);
  }
  function treePathObject(directory, context, treeish, path) {
    const result = mergeGit(directory, ['ls-tree', '-z', treeish, '--', path], { gitContext: context, encoding: null, maxBuffer: 1024 * 1024 });
    if (result.status !== 0) throw new Error(`Could not inspect ${path} in the merge tree.`);
    const output = Buffer.from(result.stdout || '');
    if (!output.length) return null;
    if (output.at(-1) !== 0) throw new Error('Git returned an incomplete tree record.');
    const header = output.subarray(0, -1).toString('utf8');
    const match = /^(\d+) (\w+) ([a-f0-9]+)\t/s.exec(header);
    if (!match) throw new Error('Git returned a malformed tree record.');
    return `${match[1]}:${match[2]}:${match[3]}`;
  }
  return { mergeSnapshotMatches, repositoryMergeSnapshot, sameGitContextIdentity, treePathObject };
}
