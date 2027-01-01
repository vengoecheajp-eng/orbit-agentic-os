import os from 'node:os';
import { lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

export function createReviewPack({ dataDirectory, readRepositoryFile, editableSourcePath }) {
  const DATA = dataDirectory;
  const REVIEW_FILE_LIMIT = 160_000;
  const REVIEW_PATH_LIMIT = 200;

  function reviewGitEnvironment() {
    const environment = {};
    for (const name of ['PATH', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT']) {
      if (process.env[name]) environment[name] = process.env[name];
    }
    const safeHome = join(DATA, '.git-safe-home');
    mkdirSync(safeHome, { recursive: true, mode: 0o700 });
    return {
      ...environment,
      HOME: safeHome,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: os.devNull,
      GIT_EXTERNAL_DIFF: '',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_TERMINAL_PROMPT: '0',
      GIT_PAGER: 'cat'
    };
  }
  function reviewRepositoryContext(directory) {
    const workTree = realpathSync(directory);
    const workTreeStat = lstatSync(workTree);
    if (!workTreeStat.isDirectory()) throw new Error('The selected Git work tree is not a directory.');
    const marker = join(workTree, '.git');
    const markerStat = lstatSync(marker);
    if (markerStat.isSymbolicLink()) throw new Error('Orbit will not follow a symbolic .git marker.');
    let gitDirectory;
    if (markerStat.isDirectory()) {
      gitDirectory = realpathSync(marker);
    } else if (markerStat.isFile() && markerStat.size <= 4096) {
      const match = readFileSync(marker, 'utf8').match(/^gitdir:\s*(.+?)\s*$/);
      if (!match) throw new Error('The linked Git worktree marker is malformed.');
      gitDirectory = realpathSync(resolve(workTree, match[1]));
    } else {
      throw new Error('The selected directory does not contain a supported Git work tree.');
    }
    if (!lstatSync(gitDirectory).isDirectory()) throw new Error('The selected Git directory is invalid.');
    return { workTree, gitDirectory };
  }
  function reviewGit(directory, args, options = {}) {
    const encoding = Object.prototype.hasOwnProperty.call(options, 'encoding') ? options.encoding : 'utf8';
    const extraConfiguration = (options.config || []).flatMap(value => ['-c', value]);
    let repository;
    try {
      repository = reviewRepositoryContext(directory);
    } catch (error) {
      const empty = encoding === null ? Buffer.alloc(0) : '';
      return { status: 128, signal: null, stdout: empty, stderr: error.message, error };
    }
    return spawnSync('git', [
      '--no-pager',
      '-c', 'core.fsmonitor=false',
      '-c', `core.hooksPath=${os.devNull}`,
      '-c', 'credential.helper=',
      '-c', 'diff.external=',
      ...extraConfiguration,
      '-C', repository.workTree,
      `--git-dir=${repository.gitDirectory}`,
      `--work-tree=${repository.workTree}`,
      ...args
    ], {
      encoding, maxBuffer: options.maxBuffer || 4 * 1024 * 1024,
      env: { ...reviewGitEnvironment(), ...(options.env || {}) }
    });
  }
  function nulBufferRecords(buffer) {
    const records = [];
    let start = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      if (buffer[index] !== 0) continue;
      records.push(buffer.subarray(start, index));
      start = index + 1;
    }
    if (start < buffer.length) records.push(buffer.subarray(start));
    return records;
  }
  function decodeReviewPath(decoder, buffer) {
    try { return { path: decoder.decode(buffer), invalid: false }; }
    catch { return { path: null, invalid: true }; }
  }
  function reviewStatus(directory, base) {
    // `git status` may run repository-defined clean/process filters while it
    // refreshes the index. Neutralize every configured identity filter before
    // asking Git to inspect worktree bytes so review cannot execute repository
    // programs (or leak the Orbit server environment to them).
    const filterConfiguration = repositoryIdentityFilterConfiguration(directory);
    const worktreeResult = reviewGit(directory, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], { encoding: null, config: filterConfiguration });
    const committedResult = reviewGit(directory, ['diff', '--name-status', '--no-renames', '-z', base, 'HEAD', '--'], { encoding: null });
    const headResult = reviewGit(directory, ['rev-parse', '--verify', 'HEAD^{commit}']);
    const treeResult = reviewGit(directory, ['rev-parse', '--verify', 'HEAD^{tree}']);
    if (worktreeResult.status !== 0 || worktreeResult.error || committedResult.status !== 0 || committedResult.error
      || headResult.status !== 0 || treeResult.status !== 0) throw new Error('Orbit could not enumerate the current branch and worktree for review.');
    const worktreeRaw = Buffer.isBuffer(worktreeResult.stdout) ? worktreeResult.stdout : Buffer.from(worktreeResult.stdout || '');
    const committedRaw = Buffer.isBuffer(committedResult.stdout) ? committedResult.stdout : Buffer.from(committedResult.stdout || '');
    const records = nulBufferRecords(worktreeRaw);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const entries = [];
    let invalidPathCount = 0;
    for (let index = 0; index < records.length; index++) {
      const record = records[index];
      if (!record.length) continue;
      const code = record.subarray(0, 2).toString('ascii');
      const originalRecord = /[RC]/.test(code) ? records[++index] || null : null;
      const decodedPath = decodeReviewPath(decoder, record.subarray(3));
      const decodedOriginal = originalRecord ? decodeReviewPath(decoder, originalRecord) : { path: null, invalid: false };
      if (decodedPath.invalid || decodedOriginal.invalid || !decodedPath.path) {
        invalidPathCount += 1;
      } else {
        entries.push({ code, path: decodedPath.path, originalPath: decodedOriginal.path });
      }
    }
    const committedRecords = nulBufferRecords(committedRaw);
    for (let index = 0; index < committedRecords.length; index += 1) {
      let status;
      try { status = decoder.decode(committedRecords[index]); }
      catch { invalidPathCount += 1; continue; }
      const pathRecord = committedRecords[++index];
      const originalRecord = /^[RC]/.test(status) ? pathRecord : null;
      const finalPathRecord = originalRecord ? committedRecords[++index] : pathRecord;
      if (!finalPathRecord) { invalidPathCount += 1; continue; }
      const decodedPath = decodeReviewPath(decoder, finalPathRecord);
      const decodedOriginal = originalRecord ? decodeReviewPath(decoder, originalRecord) : { path: null, invalid: false };
      if (decodedPath.invalid || decodedOriginal.invalid || !decodedPath.path) invalidPathCount += 1;
      else entries.push({ code: `${status[0] || 'M'} `, path: decodedPath.path, originalPath: decodedOriginal.path });
    }
    const headCommit = headResult.stdout.trim();
    const headTree = treeResult.stdout.trim();
    if (!/^[0-9a-f]{40,64}$/i.test(headCommit) || !/^[0-9a-f]{40,64}$/i.test(headTree)) throw new Error('Orbit could not bind reviewer evidence to the current branch tree.');
    return {
      rawHash: createHash('sha256').update(worktreeRaw).update('\0COMMITTED\0').update(committedRaw).digest('hex'),
      entries, invalidPathCount, headCommit, headTree
    };
  }
  function resolveReviewBase(directory, value) {
    const candidate = String(value || 'HEAD');
    if (value && !/^[0-9a-f]{40,64}$/i.test(candidate)) throw new Error('The run base revision is invalid.');
    const result = reviewGit(directory, ['rev-parse', '--verify', `${candidate}^{commit}`]);
    const revision = result.status === 0 ? result.stdout.trim() : '';
    if (!/^[0-9a-f]{40,64}$/i.test(revision)) throw new Error('The run base revision is unavailable.');
    return revision;
  }
  function localReviewFingerprint(directory, base, status, run) {
    const paths = [...new Set(status.entries.flatMap(entry => [entry.path, entry.originalPath]).filter(Boolean))];
    return createHash('sha256').update(JSON.stringify({
      version: 5, base, branch: run.branch || null, headCommit: status.headCommit, headTree: status.headTree,
      statusHash: status.rawHash, invalidPathCount: status.invalidPathCount, pathCount: paths.length,
      contextHash: createHash('sha256').update(JSON.stringify({
        prompt: run.prompt || '', gateStatus: run.gateStatus || '', gateMessage: run.gateMessage || '', gateChecks: run.gateChecks || {}
      })).digest('hex')
    })).digest('hex');
  }
  function reviewBaseIdentity(directory, base, path) {
    const listing = reviewGit(directory, ['ls-tree', '-z', base, '--', `:(literal)${path}`]);
    if (listing.status !== 0) throw new Error('Orbit could not inspect a previous file identity.');
    const record = listing.stdout.split('\0').find(Boolean);
    if (!record) return null;
    const tab = record.indexOf('\t');
    if (tab < 0) throw new Error('Orbit received malformed Git tree evidence.');
    const [mode, type, object] = record.slice(0, tab).split(' ');
    if (!mode || !type || !/^[0-9a-f]{40,64}$/i.test(object || '')) throw new Error('Orbit received malformed Git tree evidence.');
    return [mode, type, object];
  }
  function readBaseReviewFile(directory, base, path) {
    const identity = reviewBaseIdentity(directory, base, path);
    if (!identity) return null;
    const [mode, type, object] = identity;
    if (type !== 'blob' || !['100644', '100755'].includes(mode)) return { unsupported: true };
    const sizeResult = reviewGit(directory, ['cat-file', '-s', object]);
    const size = Number(sizeResult.stdout.trim());
    if (sizeResult.status !== 0 || !Number.isSafeInteger(size) || size < 0) throw new Error('Orbit could not size the previous file version.');
    if (size > REVIEW_FILE_LIMIT) return { partial: true, size };
    const content = reviewGit(directory, ['cat-file', 'blob', object], { maxBuffer: REVIEW_FILE_LIMIT + 1024 });
    if (content.status !== 0 || content.error) throw new Error('Orbit could not read the previous file version.');
    return { content: content.stdout, partial: false, size, mode };
  }
  function readCurrentReviewFile(directory, path) {
    const absolute = join(directory, path);
    let stat;
    try { stat = lstatSync(absolute); }
    catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
    if (!stat.isFile() || stat.isSymbolicLink()) return { unsupported: true };
    const source = readRepositoryFile(directory, absolute, REVIEW_FILE_LIMIT);
    return { ...source, unsupported: false, mode: stat.mode & 0o111 ? '100755' : '100644' };
  }
  function capturedReviewPatch(path, beforeFile, afterFile) {
    const before = beforeFile == null ? null : String(beforeFile.content);
    const after = afterFile == null ? null : String(afterFile.content);
    const oldLines = before == null ? [] : before.split('\n');
    const newLines = after == null ? [] : after.split('\n');
    let prefix = 0;
    while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
    let suffix = 0;
    while (suffix < oldLines.length - prefix && suffix < newLines.length - prefix
      && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix += 1;
    const contextStart = Math.max(0, prefix - 3);
    const oldChangedEnd = oldLines.length - suffix;
    const newChangedEnd = newLines.length - suffix;
    const oldContextEnd = Math.min(oldLines.length, oldChangedEnd + 3);
    const newContextEnd = Math.min(newLines.length, newChangedEnd + 3);
    const oldCount = oldContextEnd - contextStart;
    const newCount = newContextEnd - contextStart;
    const body = [
      ...oldLines.slice(contextStart, prefix).map(line => ` ${line}`),
      ...oldLines.slice(prefix, oldChangedEnd).map(line => `-${line}`),
      ...newLines.slice(prefix, newChangedEnd).map(line => `+${line}`),
      ...newLines.slice(newChangedEnd, newContextEnd).map(line => ` ${line}`)
    ];
    const header = [
      `diff --git a/${path} b/${path}`,
      before == null ? `new file mode ${afterFile.mode}` : after == null ? `deleted file mode ${beforeFile.mode}` : null,
      before != null && after != null && beforeFile.mode !== afterFile.mode ? `old mode ${beforeFile.mode}` : null,
      before != null && after != null && beforeFile.mode !== afterFile.mode ? `new mode ${afterFile.mode}` : null,
      before == null ? '--- /dev/null' : `--- a/${path}`,
      after == null ? '+++ /dev/null' : `+++ b/${path}`
    ].filter(Boolean);
    if (!body.length) return `${header.join('\n')}\n# File metadata changed; textual content was unchanged.\n`;
    return `${header.join('\n')}\n@@ -${contextStart + 1},${oldCount} +${contextStart + 1},${newCount} @@\n${body.join('\n')}\n`;
  }
  function reviewEvidenceIdentity(items) {
    const canonicalItems = [...items].sort((left, right) => left.path.localeCompare(right.path));
    return createHash('sha256').update(JSON.stringify(canonicalItems.map(item => [
      item.path,
      item.before ? [item.before.mode, createHash('sha256').update(item.before.content).digest('hex')] : null,
      item.after ? [item.after.mode, createHash('sha256').update(item.after.content).digest('hex')] : null
    ]))).digest('hex');
  }
  function changedReviewPathsBetweenTrees(directory, base, tree) {
    const result = reviewGit(directory, ['diff', '--name-only', '--no-renames', '-z', base, tree, '--'], { encoding: null });
    if (result.status !== 0 || result.error) throw new Error('Orbit could not enumerate the staged review snapshot.');
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const paths = [];
    for (const record of nulBufferRecords(Buffer.isBuffer(result.stdout) ? result.stdout : Buffer.from(result.stdout || ''))) {
      try {
        const path = decoder.decode(record);
        if (!path || !editableSourcePath(path)) throw new Error('Unsupported staged review path.');
        paths.push(path);
      } catch {
        throw new Error('The staged review snapshot contains an unsupported path.');
      }
    }
    if (paths.length > REVIEW_PATH_LIMIT) throw new Error(`The staged review snapshot exceeds Orbit's ${REVIEW_PATH_LIMIT}-path safety limit.`);
    return [...new Set(paths)];
  }
  function reviewManifestForTree(directory, base, tree) {
    const items = changedReviewPathsBetweenTrees(directory, base, tree).map(path => {
      const before = readBaseReviewFile(directory, base, path);
      const after = readBaseReviewFile(directory, tree, path);
      if (before?.unsupported || before?.partial || after?.unsupported || after?.partial || (!before && !after)) {
        throw new Error('The staged review snapshot contains unsupported or oversized evidence.');
      }
      return { path, before, after };
    });
    return { hash: reviewEvidenceIdentity(items), files: items.map(item => item.path) };
  }
  function repositoryIdentityFilterConfiguration(directory) {
    // Query the effective repository configuration. `--local` omits
    // config.worktree, which is precisely where an untrusted branch can hide a
    // filter when extensions.worktreeConfig is enabled.
    const configured = reviewGit(directory, ['config', '--name-only', '--get-regexp', '^filter\\..*\\.(clean|smudge|process|required)$']);
    if (configured.status === 1) return [];
    if (configured.status !== 0 || configured.error) throw new Error('Orbit could not inspect repository content filters safely.');
    const names = new Set();
    for (const line of configured.stdout.split('\n').filter(Boolean)) {
      const match = line.match(/^filter\.([A-Za-z0-9._-]{1,100})\.(?:clean|smudge|process|required)$/);
      if (!match) throw new Error('The repository has an unsupported content-filter configuration.');
      names.add(match[1]);
    }
    return [...names].flatMap(name => [
      `filter.${name}.clean=cat`,
      `filter.${name}.smudge=cat`,
      `filter.${name}.process=`,
      `filter.${name}.required=false`
    ]);
  }
  function assertNoCustomMergeDriver(directory) {
    const configured = reviewGit(directory, ['config', '--name-only', '--get-regexp', '^merge\\..*\\.driver$']);
    if (configured.status === 1) return;
    if (configured.status !== 0 || configured.error) throw new Error('Orbit could not inspect repository merge drivers safely.');
    if (configured.stdout.trim()) throw new Error('Automatic merge is disabled because this repository configures an executable custom merge driver. Remove it or merge the reviewed commit manually.');
  }

  return {
    REVIEW_FILE_LIMIT,
    REVIEW_PATH_LIMIT,
    reviewGit,
    reviewStatus,
    resolveReviewBase,
    localReviewFingerprint,
    readBaseReviewFile,
    readCurrentReviewFile,
    capturedReviewPatch,
    reviewEvidenceIdentity,
    reviewManifestForTree,
    assertNoCustomMergeDriver
  };
}
