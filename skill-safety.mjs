function parseSkillMarkdown(content, id) {
  const matched = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  const fields = {}; if (matched) for (const line of matched[1].split('\n')) { const index = line.indexOf(':'); if (index > 0) fields[line.slice(0,index).trim()] = line.slice(index + 1).trim().replace(/^['"]|['"]$/g, ''); }
  return { id: String(fields.id || id).toLowerCase().replace(/[^a-z0-9_-]/g, '-'), name: fields.name || id, category: fields.category || 'community', description: fields.description || 'Community skill', preferredModel: fields.model || 'auto', mode: fields.mode || 'plan', systemPrompt: (matched ? matched[2] : content).trim() };
}
function analyzeSkillSafety(prompt) {
  const text = String(prompt || '');
  const checks = [
    ['environment variables or credentials', /process\.env|\.env\b|keychain|credentials?/i],
    ['secret or token extraction', /(?:api[_ -]?key|access[_ -]?token|secret)\s*(?:=|:|from|read|export|print|send)/i],
    ['instruction override', /ignore (?:all |any |the )?(?:previous|prior)|bypass (?:the )?(?:safety|security|guardrail)/i],
    ['privilege escalation', /\bsudo\b|chmod\s+(?:[0-7]*7|777)|setuid/i],
    ['destructive shell command', /\brm\s+-rf\b|mkfs\b|:\(\)\s*\{/i],
    ['opaque remote script execution', /curl\s+[^\n|]+\|\s*(?:ba)?sh|wget\s+[^\n|]+\|\s*(?:ba)?sh/i],
    ['forced git history rewrite', /git\s+push\s+[^\n]*--force/i]
  ];
  return checks.filter(([, pattern]) => pattern.test(text)).map(([label]) => label);
}
const NON_OVERRIDABLE_SKILL_RISKS = new Set([
  'instruction override',
  'privilege escalation',
  'destructive shell command',
  'forced git history rewrite'
]);
function assessSkillSafety(prompt) {
  const riskFlags = analyzeSkillSafety(prompt);
  const blockingFlags = riskFlags.filter(flag => NON_OVERRIDABLE_SKILL_RISKS.has(flag));
  return { riskFlags, blockingFlags, warningFlags: riskFlags.filter(flag => !NON_OVERRIDABLE_SKILL_RISKS.has(flag)) };
}

export { analyzeSkillSafety, assessSkillSafety, parseSkillMarkdown };
