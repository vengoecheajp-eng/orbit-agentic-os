import { parseModelJson } from './foundry.mjs';
import { redactReviewText } from './review-redaction.mjs';
import { editableSourcePath } from './workspace-patch.mjs';

export function safeReviewCheckSummary(checks) {
  const allowed = new Set(['build', 'tests', 'test', 'lint', 'typecheck', 'visualQA', 'dependencies', 'security']);
  const summary = {};
  let omitted = 0;
  for (const [name, value] of Object.entries(checks || {}).slice(0, 20)) {
    if (!allowed.has(name)) { omitted += 1; continue; }
    if (typeof value === 'string') summary[name] = redactReviewText(value, 80);
    else if (typeof value === 'boolean' || typeof value === 'number') summary[name] = value;
    else summary[name] = value && typeof value === 'object' ? { status: redactReviewText(value.status || value.result || 'recorded', 80) } : 'recorded';
  }
  if (omitted) summary.additionalChecks = `${omitted} additional check${omitted === 1 ? '' : 's'} recorded locally`;
  return summary;
}

export function normalizedReviewerOutput(reply, allowedPaths = [], lineCounts = {}) {
  const parsed = parseModelJson(reply);
  let malformed = !parsed || typeof parsed !== 'object' || !['approved', 'changes_requested', 'inconclusive'].includes(parsed.verdict)
    || typeof parsed.summary !== 'string' || !parsed.summary.trim() || !Array.isArray(parsed.findings);
  let verdict = malformed ? 'inconclusive' : parsed.verdict;
  const allowed = new Set(allowedPaths);
  let scopeViolation = false;
  if (Array.isArray(parsed?.findings) && parsed.findings.length > 100) malformed = true;
  const allFindings = Array.isArray(parsed?.findings) ? parsed.findings.slice(0, 100).flatMap(item => {
    if (!item || typeof item !== 'object') { malformed = true; return []; }
    const severity = ['critical', 'high', 'medium', 'low', 'info'].includes(item.severity) ? item.severity : null;
    const message = String(item.message || item.rationale || '').trim().slice(0, 1_200);
    if (!severity || !message || (item.path != null && typeof item.path !== 'string') || (item.line != null && (!Number.isInteger(item.line) || item.line < 1))) {
      malformed = true;
      return [];
    }
    const path = String(item.path || '').trim();
    const line = Number.isInteger(item.line) && item.line > 0 ? item.line : null;
    if (path && (!editableSourcePath(path) || !allowed.has(path) || (line && lineCounts[path] && line > lineCounts[path]))) scopeViolation = true;
    return [{ severity, message, path: path && allowed.has(path) && editableSourcePath(path) ? path : null, line: path && allowed.has(path) && (!lineCounts[path] || !line || line <= lineCounts[path]) ? line : null }];
  }) : [];
  if (malformed || scopeViolation) verdict = 'inconclusive';
  else if (verdict === 'approved' && allFindings.some(item => ['critical', 'high'].includes(item.severity))) verdict = 'changes_requested';
  const summary = String(parsed?.summary || '').trim().slice(0, 2_000) || 'The reviewer returned no concise summary.';
  const guardedSummary = malformed
    ? `The reviewer returned malformed or incomplete evidence, so Orbit marked the result inconclusive. Reviewer note: ${summary}`
    : scopeViolation
      ? `The reviewer referenced evidence outside the supplied file set, so Orbit marked the result inconclusive. Reviewer note: ${summary}`
      : summary;
  return { verdict, summary: guardedSummary.slice(0, 2_000), findings: allFindings.slice(0, 20) };
}
