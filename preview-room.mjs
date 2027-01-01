import { existsSync, lstatSync, readFileSync, readdirSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

export function findPreviewDirectory(root) {
  if (!root || !existsSync(root)) return null;
  const queue = [{ directory: root, depth: 0 }];
  while (queue.length) {
    const { directory, depth } = queue.shift();
    try {
      const packageFile = join(directory, 'package.json');
      if (existsSync(packageFile)) {
        const pkg = JSON.parse(readFileSync(packageFile, 'utf8'));
        if (pkg.scripts?.dev) return directory;
      }
      if (depth >= 3) continue;
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory() && !['node_modules', '.git', 'dist', 'build'].includes(entry.name)) queue.push({ directory: join(directory, entry.name), depth: depth + 1 });
      }
    } catch { /* Ignore unreadable folders while looking for an app entrypoint. */ }
  }
  return null;
}
export function previewCommand(directory, port) {
  if (!directory) throw new Error('No package.json with a "dev" script found in this project. Connect the application folder (e.g. frontend).');
  const pkg = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
  if (!pkg.scripts?.dev) throw new Error('This repository has no "dev" script configured to launch a preview.');
  const isNext = /\bnext\b/.test(pkg.scripts.dev);
  return { command: process.env.ORBIT_NPM_BIN || 'npm', args: ['run', 'dev', '--', ...(isNext ? ['-H', '127.0.0.1', '-p', String(port), '--webpack'] : ['--host', '127.0.0.1', '--port', String(port), '--strictPort'])] };
}
// Links the main repository's installed dependencies into a worktree so it can
// build and preview. Secrets are deliberately never linked into untrusted code.
// Returns only the links created by this
// call, so each caller removes exactly what it added and never another
// caller's link or a real folder the agent installed.
export const ORBIT_LINK_NAMES = ['node_modules', '.env.local', '.venv'];
export function projectPackageDirectory(root) {
  if (!root || !existsSync(root)) return null;
  return findPreviewDirectory(root) || (existsSync(join(root, 'package.json')) ? root : null);
}
export function attachPreviewDependencies(previewDirectory, projectDirectory) {
  const projectApp = projectPackageDirectory(projectDirectory);
  if (!projectApp || projectApp === previewDirectory) return [];
  const created = [];
  const installedDependencies = join(projectApp, 'node_modules');
  const worktreeDependencies = join(previewDirectory, 'node_modules');
  if (!pathEntryExists(worktreeDependencies) && existsSync(installedDependencies)) {
    try { symlinkSync(installedDependencies, worktreeDependencies, 'dir'); created.push(worktreeDependencies); } catch { /* Build will report missing dependencies. */ }
  }
  return created;
}
export function pathEntryExists(path) {
  try { lstatSync(path); return true; } catch { return false; }
}
export function detachPreviewDependencies(links = []) {
  for (const link of links) {
    try { if (lstatSync(link).isSymbolicLink()) unlinkSync(link); } catch { /* It may already be gone with the worktree. */ }
  }
}
// Links folders from the main repository's matching project folder into a
// worktree project (node_modules, .venv). Returns only links it created.
export function linkSharedDirectories(worktreeDirectory, mainDirectory, names) {
  const created = [];
  for (const name of names) {
    const source = join(mainDirectory, name);
    const target = join(worktreeDirectory, name);
    if (!existsSync(source) || pathEntryExists(target)) continue;
    try { symlinkSync(source, target, statSync(source).isDirectory() ? 'dir' : 'file'); created.push(target); } catch { /* The check reports missing packages. */ }
  }
  return created;
}
// Removes every dependency/env symlink Orbit could have placed in a worktree,
// so none of them can be staged and committed by a merge.
