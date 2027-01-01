// Rules for the Git guard: which repository settings can secretly run
// commands, and how a safe config listing is turned into key/value pairs.

export function isAbsoluteSafePath(value) {
  const literal = String(value || '');
  return literal.startsWith('/') && !/[\u0000-\u001f\u007f]/u.test(literal);
}

export function gitConfigEntriesFromList(output, maxBytes) {
  const buffer = Buffer.from(output || '');
  if (buffer.length > maxBytes || (buffer.length && buffer.at(-1) !== 0)) {
    const error = new Error('Repository Git configuration exceeded the safe inspection limit.');
    error.code = 'ORBIT_UNSAFE_GIT_CONFIG';
    throw error;
  }
  return buffer.length ? buffer.subarray(0, -1).toString('utf8').split('\0').map(record => {
    const separator = record.indexOf('\n');
    return separator < 0
      ? { key: record.toLowerCase(), value: '' }
      : { key: record.slice(0, separator).toLowerCase(), value: record.slice(separator + 1) };
  }) : [];
}

export function gitPolicyViolations(entries) {
  const violations = [];
  for (const { key, value } of entries) {
    const configured = String(value || '').trim();
    if (key === 'core.worktree' && configured) violations.push({ key, reason: 'core.worktree can redirect Orbit outside the selected repository' });
    if (/^filter\..*\.(?:clean|smudge|process)$/.test(key) && configured) violations.push({ key, reason: 'repository Git filters can execute commands or transform approved bytes' });
    if (/^filter\..*\.required$/.test(key) && /^(?:1|true|yes|on)$/i.test(configured)) violations.push({ key, reason: 'a required repository Git filter is active' });
    if (/^merge\..*\.driver$/.test(key) && configured) violations.push({ key, reason: 'repository merge drivers can execute commands' });
    if (key === 'core.fsmonitor' && !/^(?:|0|false|no|off)$/i.test(configured)) violations.push({ key, reason: 'a repository fsmonitor command is active' });
  }
  return violations;
}

export function neutralizedFilterArgs(violations) {
  const configuredFilters = [...new Set((violations || []).flatMap(item => {
    const match = String(item.key || '').match(/^filter\.([A-Za-z0-9._-]{1,100})\.(?:clean|smudge|process|required)$/);
    return match ? [match[1]] : [];
  }))];
  return configuredFilters.flatMap(name => [
    '-c', `filter.${name}.clean=cat`,
    '-c', `filter.${name}.smudge=cat`,
    '-c', `filter.${name}.process=`,
    '-c', `filter.${name}.required=false`
  ]);
}
