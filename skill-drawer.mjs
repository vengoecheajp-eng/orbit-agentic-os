import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { canonicalSkillIntegrity, skillImportError, validSkillId } from './skill-box.mjs';

export function createSkillDrawer({ skillsDirectory }) {
  const SKILLS_DIR = skillsDirectory;
  function skillStoragePath(id) {
    if (!validSkillId(id)) throw skillImportError('Skill ID must contain 1–100 letters, digits, underscores, or hyphens.');
    const file = resolve(SKILLS_DIR, `${id}.json`);
    if (dirname(file) !== resolve(SKILLS_DIR)) throw skillImportError('Invalid skill storage destination.');
    return file;
  }
  function parseImportedSkillJson(content, fallbackId) {
    let parsed;
    try { parsed = JSON.parse(content); }
    catch { throw skillImportError('The skill file must contain a valid JSON object.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw skillImportError('The skill file must contain a JSON object.');
    const id = Object.hasOwn(parsed, 'id') ? parsed.id : fallbackId;
    skillStoragePath(id);
    if (typeof parsed.systemPrompt !== 'string' || !parsed.systemPrompt.trim()) throw skillImportError('Skill instructions must be a non-empty systemPrompt string.');
    const normalized = { id, systemPrompt: parsed.systemPrompt };
    for (const field of ['name', 'description', 'category', 'preferredModel', 'mode']) {
      if (Object.hasOwn(parsed, field)) {
        if (typeof parsed[field] !== 'string') throw skillImportError(`Skill ${field} must be text.`);
        normalized[field] = parsed[field];
      }
    }
    normalized.name ||= id;
    return normalized;
  }
  function inspectedSkillRecord(skill) {
    const integrity = canonicalSkillIntegrity(skill);
    return {
      ...skill,
      ...integrity.safety,
      status: integrity.safety.blockingFlags.length ? 'blocked' : 'pending_review',
      integrityVersion: 1,
      contentHash: integrity.digest,
      inspectionDigest: integrity.digest,
      bundleFiles: integrity.files,
      bundleSize: integrity.files.length
    };
  }
  function skillFileIdentity(stat) { return { dev: String(stat.dev), ino: String(stat.ino) }; }
  function sameSkillFileIdentity(stat, expected) { return Boolean(expected) && String(stat.dev) === String(expected.dev) && String(stat.ino) === String(expected.ino); }
  function readSkillFileSecure(file, { maxBytes = Infinity } = {}) {
    const before = lstatSync(file);
    if (!before.isFile()) throw new Error('Skill storage entry is not a regular file.');
    const descriptor = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    try {
      const stat = fstatSync(descriptor);
      if (!stat.isFile() || !sameSkillFileIdentity(stat, skillFileIdentity(before))) throw new Error('Skill storage entry changed or is not a regular file.');
      if (Number(stat.size) > maxBytes) throw skillImportError('Stored skill package exceeds the local safety limit.', 409);
      const bytes = readFileSync(descriptor);
      if (bytes.length > maxBytes) throw skillImportError('Stored skill package exceeds the local safety limit.', 409);
      return { content: bytes.toString('utf8'), identity: skillFileIdentity(stat) };
    } finally { closeSync(descriptor); }
  }
  return {
    inspectedSkillRecord,
    parseImportedSkillJson,
    readSkillFileSecure,
    sameSkillFileIdentity,
    skillFileIdentity,
    skillStoragePath
  };
}
