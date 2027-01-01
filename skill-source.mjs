function validateGithubSkillUrl(value) {
  const url = new URL(String(value || '').trim());
  if (!['github.com', 'raw.githubusercontent.com'].includes(url.hostname)) throw new Error('Only github.com or raw.githubusercontent.com URLs are allowed.');
  if (!/\.(md|json)$/i.test(url.pathname)) throw new Error('The URL must point to a .md or .json file.');
  if (url.hostname === 'github.com') {
    if (!/\/blob\//.test(url.pathname)) throw new Error('Use a GitHub file URL (must include /blob/).');
    url.hostname = 'raw.githubusercontent.com'; url.pathname = url.pathname.replace('/blob/', '/');
  }
  return url;
}
function githubRepositoryFromUrl(value) {
  const url = new URL(String(value || '').trim());
  if (url.hostname !== 'github.com') return null;
  const [owner, repo] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { owner, repo: repo.replace(/\.git$/i, '') };
}
function skillCandidateScore(path) {
  if (path === 'SKILL.md') return 0;
  if (path === 'skills/penetration-testing-with-strix/SKILL.md') return 1;
  if (/^skills\/[^/]+\/SKILL\.md$/i.test(path)) return 2;
  if (/(^|\/)SKILL\.md$/i.test(path)) return 3;
  return 4;
}
function githubRawSkillLocation(url) {
  if (url.hostname !== 'raw.githubusercontent.com') return null;
  const [owner, repo, branch, ...pathParts] = url.pathname.split('/').filter(Boolean);
  if (!owner || !repo || !branch || !pathParts.length) return null;
  return { owner, repo, branch, path: pathParts.join('/') };
}
function fileExtension(path) {
  const match = String(path || '').toLowerCase().match(/(\.[a-z0-9]+)$/);
  return match?.[1] || '';
}
function githubContentPath(path) {
  return String(path).split('/').map(encodeURIComponent).join('/');
}

export { fileExtension, githubContentPath, githubRawSkillLocation, githubRepositoryFromUrl, skillCandidateScore, validateGithubSkillUrl };
