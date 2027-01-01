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

export { canonicalSkillFilePath, skillImportError, strictSkillFileBytes, validSkillId };
