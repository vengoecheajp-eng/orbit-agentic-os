import { spawnSync } from 'node:child_process';

const GH = process.env.GH_BIN || 'gh';

export function normalizeGithubRepo(value) {
  const input = String(value || '').trim().replace(/\.git$/, '');
  const match = input.match(/^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+)$/i);
  if (!match) return '';
  const [, owner, repo] = match;
  if ([owner, repo].some(part => part === '.' || part === '..' || part.includes('..'))) return '';
  return `${owner}/${repo}`;
}

function githubCliReady() {
  return spawnSync(GH, ['--version'], { encoding: 'utf8' }).status === 0;
}

export async function githubRequest(path) {
  if (!process.env.GITHUB_TOKEN && githubCliReady()) {
    const response = spawnSync(GH, ['api', path], { encoding: 'utf8' });
    if (response.status !== 0) throw new Error(response.stderr.trim() || 'GitHub CLI did not respond properly.');
    return JSON.parse(response.stdout);
  }
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(`https://api.github.com${path}`, { headers });
  const body = await response.json();
  if (!response.ok) throw new Error(body.message || 'GitHub did not respond properly.');
  return body;
}
