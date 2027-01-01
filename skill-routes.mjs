// Extracted from server.mjs. Shared server state is passed in explicitly.
import { renameSync, readdirSync, lstatSync, realpathSync, unlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { assessSkillSafety, parseSkillMarkdown } from './skill-safety.mjs';
import { canonicalSkillIntegrity, validSkillId } from './skill-box.mjs';
import { validateGithubSkillUrl } from './skill-source.mjs';
import { SKILL_RUNTIME_CONTRACT, WORKFLOW_LIBRARY } from './project-intelligence.mjs';
import { RECOMMENDED_SKILL_SOURCES } from './agency-shelf.mjs';
import { loadLocalSkillBundle } from './local-skill-folder.mjs';

export function registerSkillRoutes({ AGENCY_SKILLS_DIR, MAX_STORED_SKILL_BYTES, SKILLS_DIR, agencySkillSource, agencySkillsCatalog, app, discoverGithubSkills, inspectedSkillRecord, loadGithubSkillBundle, parseImportedSkillJson, readSkillFileSecure, respondToSkillImportError, sameSkillFileIdentity, skillStoragePath, writeInspectedSkill, writeSkillFileSecure }) {
app.get('/api/skills', (_req, res) => res.json(readdirSync(SKILLS_DIR).filter(file => file.endsWith('.json')).flatMap(file => {
  try {
    const skill = JSON.parse(readSkillFileSecure(join(SKILLS_DIR, file), { maxBytes: MAX_STORED_SKILL_BYTES }).content);
    if (skill?.id !== file.replace(/\.json$/, '')) return [];
    const { systemPrompt, ...safe } = skill;
    return [safe];
  } catch { return []; }
})));
app.get('/api/skills/runtime', (_req, res) => res.json({ ok: true, runtime: SKILL_RUNTIME_CONTRACT }));
app.get('/api/workflows', (_req, res) => res.json({ ok: true, workflows: WORKFLOW_LIBRARY }));
app.get('/api/skills/catalog', (_req, res) => {
  const imported = new Set(readdirSync(SKILLS_DIR).filter(file => file.endsWith('.json')).map(file => file.replace(/\.json$/, '')));
  const local = agencySkillsCatalog().map(skill => ({ ...skill, imported: imported.has(`agency-${basename(dirname(skill.path)).toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`) }));
  res.json({ local, recommended: local.filter(skill => skill.recommended), recommendedSources: RECOMMENDED_SKILL_SOURCES });
});
app.get('/api/skills/:id', (req, res) => {
  const safeId = req.params.id;
  if (!validSkillId(safeId)) return res.status(400).json({ error: 'Invalid skill id.' });
  const file = skillStoragePath(safeId);
  let record;
  try { record = readSkillFileSecure(file, { maxBytes: MAX_STORED_SKILL_BYTES }); }
  catch (error) { return res.status(error.code === 'ENOENT' ? 404 : 409).json({ error: error.code === 'ENOENT' ? 'Skill not found.' : 'Skill storage changed or is unsafe.' }); }
  try {
    const skill = JSON.parse(record.content);
    if (skill?.id !== safeId) return res.status(409).json({ error: 'Stored skill ID does not match its local filename. Inspect it again.' });
    res.json(skill);
  }
  catch { res.status(409).json({ error: 'The stored skill is not valid JSON.' }); }
});
app.post('/api/skills/inspect-local', (req, res) => {
  try {
    const source = agencySkillSource(req.body.sourceId);
    if (!source) return res.status(404).json({ error: 'That local Agency skill is no longer available.' });
    const root = source.rootDir ? realpathSync(source.rootDir) : realpathSync(AGENCY_SKILLS_DIR);
    const file = realpathSync(join(root, source.path));
    if (!file.startsWith(`${root}/`) || basename(file) !== 'SKILL.md') return res.status(400).json({ error: 'Invalid local skill path.' });
    const bundle = loadLocalSkillBundle(file);
    const content = bundle.content;
    if (!content.trim()) return res.status(422).json({ error: 'The selected skill file is empty.' });
    const id = `agency-${basename(dirname(file)).toLowerCase().replace(/[^a-z0-9_-]/g, '-')}`;
    const parsed = parseSkillMarkdown(content, id);
    const bundleText = bundle.files.filter(item => item.encoding !== 'base64').map(item => `# ${item.path}\n${item.content}`).join('\n\n');
    const bundleFingerprint = bundle.files.map(item => `${item.path}:${item.contentHash}`).join('\n');
    const safety = assessSkillSafety(bundleText);
    const skill = {
      ...parsed,
      id,
      name: parsed.name || source.name,
      description: parsed.description || source.description,
      status: safety.blockingFlags.length ? 'blocked' : 'pending_review',
      sourceUrl: `local://agency/${source.path}`,
      contentHash: createHash('sha256').update(bundleFingerprint).digest('hex'),
      downloadedAt: new Date().toISOString(),
      ...safety,
      bundleFiles: bundle.files,
      bundleSize: bundle.files.length,
      localSource: true
    };
    const storedSkill = writeInspectedSkill(skill);
    res.status(201).json({ skill: storedSkill });
  } catch (error) { respondToSkillImportError(res, error); }
});
app.post('/api/skills/inspect-github', async (req, res) => {
  try {
    const source = String(req.body.url || '').trim();
    let url;
    try { url = validateGithubSkillUrl(source); }
    catch (directUrlError) {
      const discovery = await discoverGithubSkills(source);
      if (!discovery) throw directUrlError;
      return res.json({ ok: true, requiresSelection: true, ...discovery });
    }
    const bundle = await loadGithubSkillBundle(url);
    const content = bundle.content;
    if (!content.trim()) throw new Error('The selected skill file is empty.');
    const id = basename(url.pathname).replace(/\.(md|json)$/i, '').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const parsed = /\.json$/i.test(url.pathname) ? parseImportedSkillJson(content, id) : parseSkillMarkdown(content, id);
    skillStoragePath(parsed.id);
    const bundleFiles = bundle.files.map(file => ({
      path: file.path,
      content: file.content,
      contentHash: file.contentHash || createHash('sha256').update(file.content).digest('hex'),
      main: file.content === content && file.path.endsWith(basename(url.pathname)),
      ...(file.encoding ? { encoding: file.encoding, byteSize: file.byteSize } : {})
    }));
    const bundleText = bundleFiles.filter(file => file.encoding !== 'base64').map(file => `# ${file.path}\n${file.content}`).join('\n\n');
    const bundleFingerprint = bundleFiles.map(file => `${file.path}:${file.contentHash}`).join('\n');
    const safety = assessSkillSafety(bundleText);
    const skill = { ...parsed, id: parsed.id, status: safety.blockingFlags.length ? 'blocked' : 'pending_review', sourceUrl: url.toString(), contentHash: createHash('sha256').update(bundleFingerprint).digest('hex'), downloadedAt: new Date().toISOString(), ...safety, bundleFiles, bundleSize: bundleFiles.length };
    const storedSkill = writeInspectedSkill(skill); res.status(201).json({ skill: { ...storedSkill, systemPrompt: storedSkill.systemPrompt } });
  } catch (error) { respondToSkillImportError(res, error); }
});
app.post('/api/skills/:id/review', (req, res) => {
  const safeId = req.params.id;
  if (!validSkillId(safeId)) return res.status(400).json({ error: 'Invalid skill id.' });
  const file = skillStoragePath(safeId);
  let record;
  try { record = readSkillFileSecure(file, { maxBytes: MAX_STORED_SKILL_BYTES }); }
  catch (error) { return res.status(error.code === 'ENOENT' ? 404 : 409).json({ error: error.code === 'ENOENT' ? 'Skill not found.' : 'Skill storage changed or is unsafe.' }); }
  let skill;
  try {
    const stored = JSON.parse(record.content);
    if (stored?.id !== safeId) return res.status(409).json({ error: 'Stored skill ID does not match its local filename. Import it again.' });
    skill = inspectedSkillRecord(stored);
  }
  catch (error) { return res.status(409).json({ error: `Skill integrity review failed: ${error.message}` }); }
  Object.assign(skill, { reviewedAt: new Date().toISOString() });
  delete skill.approvedAt;
  delete skill.approvedDigest;
  try { writeSkillFileSecure(file, `${JSON.stringify(skill, null, 2)}\n`, { expectedIdentity: record.identity }); }
  catch { return res.status(409).json({ error: 'Skill storage changed during review. Retry after inspecting the local file.' }); }
  res.json({ ok: true, skill });
});
app.post('/api/skills/:id/approve', (req, res) => {
  const safeId = req.params.id;
  if (!validSkillId(safeId)) return res.status(400).json({ error: 'Invalid skill id.' });
  const file = skillStoragePath(safeId);
  let record;
  try { record = readSkillFileSecure(file, { maxBytes: MAX_STORED_SKILL_BYTES }); }
  catch (error) { return res.status(error.code === 'ENOENT' ? 404 : 409).json({ error: error.code === 'ENOENT' ? 'Skill not found.' : 'Skill storage changed or is unsafe.' }); }
  let skill;
  try { skill = JSON.parse(record.content); }
  catch { return res.status(409).json({ error: 'The stored skill is not valid JSON. Inspect it again.' }); }
  if (skill?.id !== safeId) return res.status(409).json({ error: 'Stored skill ID does not match its local filename. Review it again.' });
  let integrity;
  try { integrity = canonicalSkillIntegrity(skill); }
  catch (error) { return res.status(409).json({ error: `Skill integrity verification failed: ${error.message}` }); }
  if (skill.integrityVersion !== 1 || skill.inspectionDigest !== integrity.digest || skill.contentHash !== integrity.digest) {
    return res.status(409).json({ error: 'This skill changed after inspection. Review it again before approval.' });
  }
  if (integrity.safety.blockingFlags.length) {
    Object.assign(skill, integrity.safety, { status: 'blocked', reviewedAt: new Date().toISOString() });
    try { writeSkillFileSecure(file, `${JSON.stringify(skill, null, 2)}\n`, { expectedIdentity: record.identity }); }
    catch { return res.status(409).json({ error: 'Skill storage changed during approval. Review it again.' }); }
    return res.status(422).json({ error: 'This skill was blocked by safety rules.', blockingFlags: integrity.safety.blockingFlags });
  }
  Object.assign(skill, integrity.safety, { bundleFiles: integrity.files });
  skill.status = 'approved';
  skill.approvedDigest = integrity.digest;
  skill.approvedAt = new Date().toISOString();
  try { writeSkillFileSecure(file, `${JSON.stringify(skill, null, 2)}\n`, { expectedIdentity: record.identity }); }
  catch { return res.status(409).json({ error: 'Skill storage changed during approval. Review it again.' }); }
  res.json({ ok: true, skill: { ...skill, systemPrompt: undefined } });
});
app.delete('/api/skills/:id', (req, res) => {
  const safeId = req.params.id;
  if (!validSkillId(safeId)) return res.status(400).json({ error: 'Invalid skill id.' });
  const file = skillStoragePath(safeId);
  let record;
  try { record = readSkillFileSecure(file, { maxBytes: MAX_STORED_SKILL_BYTES }); }
  catch (error) { return res.status(error.code === 'ENOENT' ? 404 : 409).json({ error: error.code === 'ENOENT' ? 'Skill not found.' : 'Skill storage changed or is unsafe.' }); }
  const tombstone = join(SKILLS_DIR, `.delete-${randomUUID()}.json`);
  try {
    renameSync(file, tombstone);
    const moved = lstatSync(tombstone);
    if (!moved.isFile() || !sameSkillFileIdentity(moved, record.identity)) {
      try { renameSync(tombstone, file); } catch { /* keep fail-closed */ }
      return res.status(409).json({ error: 'Skill storage changed during deletion. Nothing was approved or executed.' });
    }
    unlinkSync(tombstone);
  } catch { return res.status(409).json({ error: 'Skill storage changed during deletion.' }); }
  res.json({ ok: true });
});
}
