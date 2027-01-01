// Extracted from server.mjs. Shared server state is passed in explicitly.
import { basename, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { githubRequest } from './github-client.mjs';
import { MAX_SKILL_BUNDLE_BYTES, MAX_SKILL_BUNDLE_FILES, skillImportError } from './skill-box.mjs';
import { fileExtension, githubContentPath, githubRawSkillLocation, githubRepositoryFromUrl, skillCandidateScore } from './skill-source.mjs';
import { createSkillDrawer } from './skill-drawer.mjs';
import { SKILL_BINARY_EXTENSIONS, SKILL_BUNDLE_EXTENSIONS } from './local-skill-folder.mjs';

export function createSkillSources({ SKILLS_DIR, atomicReplaceFile }) {
async function discoverGithubSkills(value) {
  const repository = githubRepositoryFromUrl(value);
  if (!repository) return null;
  let details;
  try { details = await githubRequest(`/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`); }
  catch (error) { throw new Error(`GitHub repository not found or unavailable: ${error.message}`); }
  const branch = String(details.default_branch || 'main');
  let tree;
  try { tree = await githubRequest(`/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`); }
  catch (error) { throw new Error(`GitHub could not list repository files: ${error.message}`); }
  if (tree.truncated) throw new Error('This repository is too large to inspect safely. Paste a direct SKILL.md URL instead.');
  const candidates = (tree.tree || [])
    .filter(entry => entry.type === 'blob' && (/(^|\/)SKILL\.md$/i.test(entry.path) || /(^|\/)skill[\w.-]*\.json$/i.test(entry.path)))
    .map(entry => ({
      path: entry.path,
      url: `https://raw.githubusercontent.com/${repository.owner}/${repository.repo}/${encodeURIComponent(branch)}/${entry.path.split('/').map(encodeURIComponent).join('/')}`
    }))
    .sort((a, b) => skillCandidateScore(a.path) - skillCandidateScore(b.path) || a.path.localeCompare(b.path))
    .slice(0, 20);
  if (!candidates.length) throw new Error('No SKILL.md or skill JSON file was found in this repository.');
  return { repository: `${repository.owner}/${repository.repo}`, branch, candidates };
}
const MAX_STORED_SKILL_BYTES = 2 * 1024 * 1024;
async function githubBundleDirectory({ owner, repo, branch, directory }) {
  const files = [];
  const visit = async path => {
    if (files.length >= MAX_SKILL_BUNDLE_FILES) return;
    const contents = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${githubContentPath(path)}?ref=${encodeURIComponent(branch)}`);
    for (const entry of Array.isArray(contents) ? contents : [contents]) {
      if (files.length >= MAX_SKILL_BUNDLE_FILES) return;
      if (entry.type === 'dir') await visit(entry.path);
      else if (entry.type === 'file' && SKILL_BUNDLE_EXTENSIONS.has(fileExtension(entry.path))) files.push({ path: entry.path });
    }
  };
  await visit(directory);
  return files;
}
async function githubSkillFile({ owner, repo, branch, path }) {
  const details = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${githubContentPath(path)}?ref=${encodeURIComponent(branch)}`);
  if (!details?.content || details.encoding !== 'base64') throw new Error(`GitHub could not read ${path}.`);
  return Buffer.from(details.content, 'base64');
}
async function githubRootSkillFiles({ owner, repo, branch, path }) {
  const files = [{ path }];
  const contents = await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents?ref=${encodeURIComponent(branch)}`);
  const packageDirectories = new Set(['references', 'scripts', 'assets', 'agents']);
  for (const entry of Array.isArray(contents) ? contents : []) {
    if (files.length >= MAX_SKILL_BUNDLE_FILES) break;
    if (entry.type === 'dir' && packageDirectories.has(entry.name.toLowerCase())) {
      const nested = await githubBundleDirectory({ owner, repo, branch, directory: entry.path });
      for (const file of nested) if (!files.some(candidate => candidate.path === file.path) && files.length < MAX_SKILL_BUNDLE_FILES) files.push(file);
    } else if (entry.type === 'file' && entry.path !== path && SKILL_BUNDLE_EXTENSIONS.has(fileExtension(entry.path))) {
      files.push({ path: entry.path });
    }
  }
  return files;
}
async function loadGithubSkillBundle(url) {
  const location = githubRawSkillLocation(url);
  if (!location) {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`GitHub responded with ${response.status}.`);
    const content = await response.text();
    return { content, files: [{ path: basename(url.pathname), content }], bundled: false };
  }
  const directory = dirname(location.path);
  // For a repository-root skill, collect only its standard package resources
  // instead of treating the entire repository as executable skill content.
  const candidates = directory === '.'
    ? await githubRootSkillFiles(location)
    : await githubBundleDirectory({ ...location, directory });
  const ordered = candidates.sort((a, b) => Number(a.path !== location.path) - Number(b.path !== location.path) || a.path.localeCompare(b.path));
  if (!ordered.some(file => file.path === location.path)) ordered.unshift({ path: location.path });
  let totalBytes = 0;
  const files = [];
  for (const file of ordered) {
    const bytes = await githubSkillFile({ ...location, path: file.path });
    totalBytes += bytes.length;
    if (totalBytes > MAX_SKILL_BUNDLE_BYTES) throw new Error('This skill package is too large to inspect safely. Choose a smaller skill folder.');
    const binary = SKILL_BINARY_EXTENSIONS.has(fileExtension(file.path));
    files.push({ path: file.path, content: bytes.toString(binary ? 'base64' : 'utf8'), ...(binary ? { encoding: 'base64', byteSize: bytes.length } : {}), contentHash: createHash('sha256').update(bytes).digest('hex') });
  }
  const main = files.find(file => file.path === location.path);
  return { content: main?.content || '', files, bundled: files.length > 1 };
}
const {
  inspectedSkillRecord,
  parseImportedSkillJson,
  readSkillFileSecure,
  sameSkillFileIdentity,
  skillFileIdentity,
  skillStoragePath
} = createSkillDrawer({ skillsDirectory: SKILLS_DIR });
function writeSkillFileSecure(file, content, { expectedIdentity = null, exclusive = false } = {}) {
  atomicReplaceFile(file, content, { expectedIdentity, exclusive });
}
function writeInspectedSkill(skill) {
  const inspected = inspectedSkillRecord(skill);
  const file = skillStoragePath(inspected.id);
  let existingRecord;
  try { existingRecord = readSkillFileSecure(file, { maxBytes: MAX_STORED_SKILL_BYTES }); }
  catch (error) { if (error.code !== 'ENOENT') throw skillImportError('The local skill destination is unsafe or changed during inspection.', 409); }
  if (existingRecord) {
    let previous;
    try { previous = JSON.parse(existingRecord.content); }
    catch { throw skillImportError('An unreadable package already uses this skill ID. Choose another ID.', 409); }
    if (previous?.status === 'approved') throw skillImportError('This skill ID is already approved. Remove the existing skill explicitly before importing an update.', 409);
    if (!['pending_review', 'blocked'].includes(previous?.status)) throw skillImportError('An existing package uses this skill ID. Choose another ID.', 409);
  }
  try { writeSkillFileSecure(file, `${JSON.stringify(inspected, null, 2)}\n`, { expectedIdentity: existingRecord?.identity || null, exclusive: !existingRecord }); }
  catch { throw skillImportError('The inspected skill could not be saved locally.'); }
  return inspected;
}
function respondToSkillImportError(res, error) {
  return res.status(error.skillImportStatus || 422).json({ error: error.skillImportStatus ? error.message : 'Could not inspect this skill package. Check its source and try again.' });
}

return { discoverGithubSkills, MAX_STORED_SKILL_BYTES, loadGithubSkillBundle, inspectedSkillRecord, parseImportedSkillJson, readSkillFileSecure, sameSkillFileIdentity, skillFileIdentity, skillStoragePath, writeSkillFileSecure, writeInspectedSkill, respondToSkillImportError };
}
