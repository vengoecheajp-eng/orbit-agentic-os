import { lstatSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { ORBIT_LINK_NAMES } from './preview-room.mjs';
import { editableSourcePath } from './workspace-patch.mjs';

export function createMergePhoto({ dataDirectory, reviewGit, reviewStatus }) {
  const DATA = dataDirectory;
  function mergePathExcluded(path, excludedPaths) {
    if (path.split('/').some(part => ORBIT_LINK_NAMES.includes(part))) return true;
    return excludedPaths.some(excluded => path === excluded || path.startsWith(`${excluded}/`));
  }
  function snapshotWorktreeTree(directory, headCommit, excludedPaths = []) {
    const status = reviewStatus(directory, headCommit);
    if (status.invalidPathCount) throw new Error('The isolated worktree contains a path that Orbit cannot safely snapshot.');
    const paths = [...new Set(status.entries.flatMap(entry => [entry.path, entry.originalPath]).filter(Boolean))].sort();
    if (paths.length > 1_000) throw new Error('The isolated worktree exceeds Orbit\'s 1,000-path merge safety limit. Split the change into smaller reviewed runs.');
    const temporaryDirectory = mkdtempSync(join(DATA, 'merge-index-'));
    const indexFile = join(temporaryDirectory, 'index');
    const indexEnvironment = { GIT_INDEX_FILE: indexFile };
    const included = [];
    try {
      const initialized = reviewGit(directory, ['read-tree', headCommit], { env: indexEnvironment });
      if (initialized.status !== 0 || initialized.error) throw new Error('Orbit could not initialize the isolated merge snapshot.');
      for (const path of paths) {
        if (mergePathExcluded(path, excludedPaths)) continue;
        if (!editableSourcePath(path)) throw new Error(`The isolated worktree contains a protected or unsupported merge path: ${path}`);
        const absolute = join(directory, path);
        let stat;
        try { stat = lstatSync(absolute); }
        catch (error) {
          if (error?.code !== 'ENOENT') throw error;
          const removed = reviewGit(directory, ['update-index', '--force-remove', '--', path], { env: indexEnvironment });
          if (removed.status !== 0 || removed.error) throw new Error(`Orbit could not record the reviewed deletion of ${path}.`);
          included.push(path);
          continue;
        }
        if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`The isolated worktree contains an unsupported filesystem entry: ${path}`);
        const object = reviewGit(directory, ['hash-object', '-w', '--no-filters', '--', path]);
        const objectId = object.stdout.trim();
        if (object.status !== 0 || object.error || !/^[0-9a-f]{40,64}$/i.test(objectId)) throw new Error(`Orbit could not snapshot the exact bytes of ${path}.`);
        const mode = stat.mode & 0o111 ? '100755' : '100644';
        const updated = reviewGit(directory, ['update-index', '--add', '--cacheinfo', `${mode},${objectId},${path}`], { env: indexEnvironment });
        if (updated.status !== 0 || updated.error) throw new Error(`Orbit could not add ${path} to the isolated merge snapshot.`);
        included.push(path);
      }
      const written = reviewGit(directory, ['write-tree'], { env: indexEnvironment });
      const tree = written.stdout.trim();
      if (written.status !== 0 || written.error || !/^[0-9a-f]{40,64}$/i.test(tree)) throw new Error('Orbit could not write the isolated merge snapshot.');
      return { tree, paths: included };
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
  return { mergePathExcluded, snapshotWorktreeTree };
}
