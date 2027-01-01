import { createHash } from 'node:crypto';
import { assessSkillSafety } from './skill-safety.mjs';

function validSkillId(id) { return typeof id === 'string' && id.length > 0 && id.length <= 100 && !/[^a-z0-9_-]/i.test(id); }
function skillImportError(message, status = 422) { return Object.assign(new Error(message), { skillImportStatus: status }); }
function canonicalSkillFilePath(value) {
  const path = String(value || '');
  if (!path || path.length > 300 || path.startsWith('/') || path.includes('\\') || path.includes(':') || /[\x00-\x1f\x7f]/.test(path)) {
    throw skillImportError('Skill package contains an unsafe file path.');
  }
  const parts = path.split('/');
  const windowsDeviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
  if (parts.some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git' || /[. ]$/.test(part) || windowsDeviceName.test(part))) {
    throw skillImportError('Skill package contains an unsafe file path.');
  }
  return parts.join('/');
}
function strictSkillFileBytes(file) {
  if (typeof file.content !== 'string') throw skillImportError('Every skill package file must contain text or base64 data.');
  if (!file.encoding || file.encoding === 'utf8') return Buffer.from(file.content, 'utf8');
  if (file.encoding !== 'base64') throw skillImportError('Skill package contains an unsupported file encoding.');
  const compact = file.content.replace(/\s/g, '');
  if (!compact || compact.length % 4 === 1 || !/^[A-Za-z0-9+/]*={0,2}$/.test(compact)) throw skillImportError('Skill package contains invalid base64 data.');
  const bytes = Buffer.from(compact, 'base64');
  if (bytes.toString('base64').replace(/=+$/, '') !== compact.replace(/=+$/, '')) throw skillImportError('Skill package contains invalid base64 data.');
  return bytes;
}

const MAX_SKILL_BUNDLE_FILES = 48;
const MAX_SKILL_BUNDLE_BYTES = 500000;
// The parsed instruction text is duplicated in some package formats (once as
// systemPrompt and once in SKILL.md). Bound it independently so a hand-edited
// local record cannot turn review/runtime validation into an unbounded read.
const MAX_SKILL_SYSTEM_PROMPT_BYTES = 500000;
const MAX_SKILL_METADATA_FIELD_BYTES = 16384;
function canonicalSkillIntegrity(skill) {
  if (!skill || typeof skill !== 'object' || Array.isArray(skill) || !validSkillId(skill.id)) throw skillImportError('Stored skill metadata is invalid.');
  if (typeof skill.systemPrompt !== 'string' || !skill.systemPrompt.trim()) throw skillImportError('Stored skill instructions are missing.');
  if (Buffer.byteLength(skill.systemPrompt, 'utf8') > MAX_SKILL_SYSTEM_PROMPT_BYTES) throw skillImportError('Stored skill instructions exceed the 500 KB safety limit.');
  const sourceFiles = Array.isArray(skill.bundleFiles) && skill.bundleFiles.length
    ? skill.bundleFiles
    : [{ path: 'SKILL.md', content: skill.systemPrompt, main: true }];
  if (sourceFiles.length > MAX_SKILL_BUNDLE_FILES) throw skillImportError('Skill package contains too many files.');
  const seen = new Set();
  let totalBytes = 0;
  let mainCount = 0;
  const files = sourceFiles.map(file => {
    if (!file || typeof file !== 'object') throw skillImportError('Skill package contains an invalid file record.');
    const path = canonicalSkillFilePath(file.path);
    const collisionKey = path.toLowerCase();
    if (seen.has(collisionKey)) throw skillImportError('Skill package contains duplicate file paths.');
    seen.add(collisionKey);
    const bytes = strictSkillFileBytes(file);
    totalBytes += bytes.length;
    if (totalBytes > MAX_SKILL_BUNDLE_BYTES) throw skillImportError('Skill package exceeds the 500 KB safety limit.');
    const main = file.main === true;
    if (main) mainCount += 1;
    return {
      path,
      content: file.content,
      ...(file.encoding === 'base64' ? { encoding: 'base64', byteSize: bytes.length } : {}),
      contentHash: createHash('sha256').update(bytes).digest('hex'),
      ...(main ? { main: true } : {})
    };
  });
  if (mainCount > 1) throw skillImportError('Skill package must not declare more than one main file.');

  const executionMetadata = {};
  for (const field of ['id', 'name', 'description', 'category', 'preferredModel', 'mode', 'systemPrompt']) {
    if (skill[field] !== undefined && typeof skill[field] !== 'string') throw skillImportError(`Stored skill ${field} must be text.`);
    const value = String(skill[field] || '');
    if (field !== 'systemPrompt' && Buffer.byteLength(value, 'utf8') > MAX_SKILL_METADATA_FIELD_BYTES) {
      throw skillImportError(`Stored skill ${field} exceeds the metadata safety limit.`);
    }
    executionMetadata[field] = value;
  }
  const canonicalFiles = [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(file => ({ path: file.path, encoding: file.encoding || 'utf8', byteSize: file.byteSize ?? Buffer.byteLength(file.content, 'utf8'), contentHash: file.contentHash, main: file.main === true }));
  const digest = createHash('sha256').update(JSON.stringify({ version: 1, metadata: executionMetadata, files: canonicalFiles })).digest('hex');
  const safetyText = [
    ...['name', 'description', 'category', 'preferredModel', 'mode'].map(field => `${field}: ${executionMetadata[field]}`),
    skill.systemPrompt,
    ...files.filter(file => file.encoding !== 'base64').map(file => `# ${file.path}\n${file.content}`)
  ].join('\n\n');
  return { digest, files, safety: assessSkillSafety(safetyText) };
}

export {
  MAX_SKILL_BUNDLE_BYTES,
  MAX_SKILL_BUNDLE_FILES,
  MAX_SKILL_METADATA_FIELD_BYTES,
  MAX_SKILL_SYSTEM_PROMPT_BYTES,
  canonicalSkillFilePath,
  canonicalSkillIntegrity,
  skillImportError,
  strictSkillFileBytes,
  validSkillId
};
