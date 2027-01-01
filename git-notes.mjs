export function splitNulGitRecords(output) {
  const bytes = Buffer.from(output || '');
  if (bytes.length && bytes.at(-1) !== 0) throw new Error('Git returned an incomplete NUL-delimited status record.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const records = [];
  let start = 0;
  for (let index = 0; index < bytes.length; index += 1) {
    if (bytes[index] !== 0) continue;
    records.push(decoder.decode(bytes.subarray(start, index)));
    start = index + 1;
  }
  return records;
}
export function parsePorcelainV2Z(output) {
  const source = splitNulGitRecords(output);
  const records = [];
  for (let index = 0; index < source.length; index += 1) {
    const record = source[index];
    if (!record) continue;
    if (record.startsWith('1 ')) {
      const match = /^1 ([^ ]{2}) ([^ ]+) [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ (.*)$/s.exec(record);
      if (!match) throw new Error('Git returned a malformed ordinary status record.');
      records.push({ kind: 'ordinary', xy: match[1], submodule: match[2], path: match[3], originalPath: null });
      continue;
    }
    if (record.startsWith('2 ')) {
      const match = /^2 ([^ ]{2}) ([^ ]+) [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ (.*)$/s.exec(record);
      if (!match || index + 1 >= source.length) throw new Error('Git returned a malformed rename/copy status record.');
      records.push({ kind: 'rename', xy: match[1], submodule: match[2], path: match[3], originalPath: source[++index] });
      continue;
    }
    if (record.startsWith('u ')) {
      const match = /^u ([^ ]{2}) ([^ ]+) [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ (.*)$/s.exec(record);
      if (!match) throw new Error('Git returned a malformed unmerged status record.');
      records.push({ kind: 'unmerged', xy: match[1], submodule: match[2], path: match[3], originalPath: null });
      continue;
    }
    if (record.startsWith('? ') || record.startsWith('! ')) {
      records.push({ kind: record[0] === '?' ? 'untracked' : 'ignored', xy: record[0], submodule: 'N...', path: record.slice(2), originalPath: null });
      continue;
    }
    if (record.startsWith('# ')) continue;
    throw new Error('Git returned an unsupported porcelain-v2 status record.');
  }
  return records;
}

export function allowedProjectMemoryStatus(records) {
  return records.every(record => record.path === 'PROJECT_MEMORY.md'
    && record.originalPath === null
    && ((record.kind === 'ordinary' && record.xy === '.M' && record.submodule === 'N...')
      // Orbit can create Project Brain for an existing repository before the
      // owner chooses to track it. It is still bounded, hashed control-plane
      // state and must not make the first reviewed merge impossible.
      || record.kind === 'untracked'));
}
