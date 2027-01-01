import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyPath, hasEcosystemMarker } from './ecosystems.mjs';
import { safeDependencyRelativePath } from './dependency-gate.mjs';

export const DEPENDENCY_FILE_MAX_BYTES = 16 * 1024 * 1024;
export const DEPENDENCY_TOTAL_MAX_BYTES = 64 * 1024 * 1024;

export function changedPaths(worktreePath, base) {
  const tracked = spawnSync('git', ['-C', worktreePath, 'diff', '--name-only', '-z', base, '--'], { encoding: null, maxBuffer: 16 * 1024 * 1024 });
  const untracked = spawnSync('git', ['-C', worktreePath, 'ls-files', '-z', '--others', '--exclude-standard'], { encoding: null, maxBuffer: 16 * 1024 * 1024 });
  if (tracked.status !== 0 || untracked.status !== 0) throw new Error('Orbit could not inspect dependency filenames safely.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const decode = output => Buffer.from(output || []).toString('binary').split('\0').filter(Boolean).map(bytes => {
    let path;
    try { path = decoder.decode(Buffer.from(bytes, 'binary')); }
    catch { throw new Error('A changed dependency filename is not valid UTF-8 and requires manual review.'); }
    if (/^[\\/]|(?:^|\/)\.\.(?:\/|$)|[\u0000-\u001f\u007f]/u.test(path) || path.split('/').some(part => part !== part.trim())) {
      throw new Error(`Orbit cannot safely review the changed filename ${JSON.stringify(path)}. Rename it before verification.`);
    }
    return path;
  });
  return [...new Set([...decode(tracked.stdout), ...decode(untracked.stdout)])];
}
// The project folder a manifest belongs to (requirements/dev.txt → its parent).
export function projectDirectoryFor(worktreePath, path, ecosystem) {
  let directory = join(worktreePath, dirname(path));
  while (directory.startsWith(worktreePath)) {
    if (hasEcosystemMarker(directory, ecosystem)) return directory;
    if (directory === worktreePath) break;
    directory = dirname(directory);
  }
  return join(worktreePath, dirname(path));
}

export function createDependencyReader({ mergeGit, sha256 }) {
  function dependencyFileRecord(rootPath, relativePath, info = classifyPath(relativePath)) {
    const path = safeDependencyRelativePath(relativePath);
    if (!info) throw new Error(`Orbit could not classify dependency file ${JSON.stringify(path)}.`);
    const root = realpathSync(rootPath);
    const absolute = resolve(root, path);
    if (absolute !== root && !absolute.startsWith(`${root}${sep}`)) throw new Error('Dependency file escapes the project directory.');
    let entry;
    try { entry = lstatSync(absolute, { bigint: true }); }
    catch (error) { throw new Error(`Orbit could not inspect dependency file ${path}: ${error.message}`); }
    if (entry.isSymbolicLink()) throw new Error(`Dependency files cannot be symbolic links: ${path}`);
    if (!entry.isFile()) throw new Error(`Dependency files must be regular files: ${path}`);
    if (entry.size > BigInt(DEPENDENCY_FILE_MAX_BYTES)) throw new Error(`Dependency file is too large for automatic review: ${path}`);
    const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);
    let descriptor;
    try {
      descriptor = openSync(absolute, flags);
      const before = fstatSync(descriptor, { bigint: true });
      if (!before.isFile() || before.size > BigInt(DEPENDENCY_FILE_MAX_BYTES)) throw new Error('not a bounded regular file');
      const bytes = readFileSync(descriptor);
      const after = fstatSync(descriptor, { bigint: true });
      if (before.dev !== after.dev || before.ino !== after.ino || before.mode !== after.mode || before.size !== after.size || before.mtimeNs !== after.mtimeNs || BigInt(bytes.length) !== after.size) {
        throw new Error('changed while Orbit was reading it');
      }
      const canonical = realpathSync(absolute);
      if (canonical !== root && !canonical.startsWith(`${root}${sep}`)) throw new Error('resolved outside the project directory');
      return {
        bytes,
        snapshot: {
          path,
          ecosystem: info.ecosystem,
          kind: info.kind,
          type: 'file',
          mode: Number(after.mode & 0o7777n),
          bytes: bytes.length,
          sha256: sha256(bytes)
        }
      };
    } catch (error) {
      throw new Error(`Orbit could not safely read dependency file ${path}: ${error.message}`);
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }

  function gitDependencyBlob(directory, commit, path, info) {
    const listing = mergeGit(directory, ['ls-tree', '-z', commit, '--', path], { encoding: null, maxBuffer: 1024 * 1024 });
    if (listing.status !== 0 || !listing.stdout?.length) return null;
    const header = Buffer.from(listing.stdout).toString('utf8').split('\0', 1)[0];
    const match = header.match(/^(\d+)\s+(\w+)\s+([a-f0-9]+)\t/);
    if (!match || match[2] !== 'blob') throw new Error(`Dependency path ${path} is not a regular Git blob.`);
    const sizeResult = mergeGit(directory, ['cat-file', '-s', match[3]], { encoding: 'utf8', maxBuffer: 1024 });
    const size = Number(sizeResult.stdout?.trim());
    if (sizeResult.status !== 0 || !Number.isSafeInteger(size) || size < 0 || size > DEPENDENCY_FILE_MAX_BYTES) throw new Error(`Dependency file is too large or unreadable in Git: ${path}`);
    const result = mergeGit(directory, ['cat-file', 'blob', match[3]], { encoding: null, maxBuffer: DEPENDENCY_FILE_MAX_BYTES + 1 });
    if (result.status !== 0 || result.stdout.length !== size) throw new Error(`Orbit could not read dependency file ${path} from Git.`);
    const bytes = Buffer.from(result.stdout);
    return {
      bytes,
      snapshot: {
        path,
        ecosystem: info.ecosystem,
        kind: info.kind,
        type: 'file',
        gitObjectType: 'blob',
        mode: Number.parseInt(match[1].slice(-4), 8),
        bytes: bytes.length,
        sha256: sha256(bytes)
      }
    };
  }
  function assertDependencyTreeSafe(rootPath) {
    const root = realpathSync(rootPath);
    const queue = [{ path: root, depth: 0 }];
    const skipped = new Set(['.git', 'node_modules', '.venv', 'vendor', 'target', 'deps', '_build', '.dart_tool', '.build']);
    let entries = 0;
    let bytes = 0;
    const startedAt = Date.now();
    while (queue.length) {
      const current = queue.shift();
      if (current.depth > 12) throw new Error('Dependency tree is nested too deeply for safe automatic review.');
      let names;
      try { names = readdirSync(current.path); }
      catch (error) { throw new Error(`Orbit could not inspect the dependency tree: ${error.message}`); }
      for (const name of names) {
        entries += 1;
        if (entries > 50_000 || Date.now() - startedAt > 2_000) throw new Error('Dependency tree inspection exceeded its safe limit.');
        if (skipped.has(name)) continue;
        const absolute = join(current.path, name);
        const candidate = relative(root, absolute).replaceAll('\\', '/');
        const info = classifyPath(candidate);
        let stat;
        try { stat = lstatSync(absolute); }
        catch (error) { throw new Error(`Orbit could not inspect dependency path ${candidate}: ${error.message}`); }
        if (stat.isDirectory() && !stat.isSymbolicLink()) {
          if (info) throw new Error(`Dependency configuration must be a regular file: ${candidate}`);
          queue.push({ path: absolute, depth: current.depth + 1 });
          continue;
        }
        if (!info) continue;
        const record = dependencyFileRecord(root, candidate, info);
        bytes += record.bytes.length;
        if (bytes > DEPENDENCY_TOTAL_MAX_BYTES) throw new Error('Dependency tree exceeds the safe automatic-review size limit.');
      }
    }
  }
  return { assertDependencyTreeSafe, dependencyFileRecord, gitDependencyBlob };
}
