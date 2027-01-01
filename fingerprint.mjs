import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

export function readManifestText(text) {
  try { return JSON.parse(text); } catch { return null; }
}
export function sha256(text) { return createHash('sha256').update(Buffer.isBuffer(text) ? text : String(text)).digest('hex'); }
export function runBaseCommit(run, project) {
  if (run.baseCommit) return run.baseCommit;
  const mainHead = spawnSync('git', ['-C', project.repoPath, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const base = mainHead && spawnSync('git', ['-C', run.worktreePath, 'merge-base', 'HEAD', mainHead], { encoding: 'utf8' });
  return base?.status === 0 ? base.stdout.trim() : null;
}
