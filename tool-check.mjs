import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export function commandExists(command) {
  if (existsSync(command)) return true;
  try {
    const res = spawnSync('which', [command], { encoding: 'utf8' });
    return res.status === 0 && Boolean(res.stdout.trim());
  } catch {
    return false;
  }
}
export function commandResult(command, args, options = {}) {
  try {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 5000, ...options });
    return `${result.stdout || ''}${result.stderr || ''}`.trim();
  } catch { return ''; }
}

export function createToolCheck({ githubCli }) {
  const GH = githubCli;
  function ghAvailable() { return spawnSync(GH, ['--version'], { encoding: 'utf8' }).status === 0; }
  return { ghAvailable };
}
export function isGitRepo(directory) {
  return Boolean(directory) && existsSync(directory) && spawnSync('git', ['-C', directory, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' }).status === 0;
}

