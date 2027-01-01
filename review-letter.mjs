import { existsSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { containsSensitiveReviewMaterial, redactReviewText, REVIEW_DIFF_LIMIT, sanitizeReviewText } from './review-redaction.mjs';
import { safeReviewCheckSummary } from './review-verdict.mjs';
import { editableSourcePath } from './workspace-patch.mjs';

export function createReviewLetter(tools) {
  const {
    REVIEW_PATH_LIMIT,
    capturedReviewPatch,
    localReviewFingerprint,
    readBaseReviewFile,
    readCurrentReviewFile,
    resolveReviewBase,
    reviewEvidenceIdentity,
    reviewStatus
  } = tools;
  function reviewEvidenceForRun(run) {
    if (!run?.worktreePath || !existsSync(run.worktreePath)) throw new Error('The isolated worktree is unavailable for review.');
    const directory = realpathSync(run.worktreePath);
    const base = resolveReviewBase(directory, run.baseCommit);
    const status = reviewStatus(directory, base);
    const stateFingerprint = localReviewFingerprint(directory, base, status, run);
    const coverage = {
      complete: true, changedPathCount: 0, includedPathCount: 0, protectedPathCount: 0,
      sensitiveContentCount: 0, unsupportedPathCount: 0, truncatedFileCount: 0,
      omittedPathCount: 0, unaccountedPathCount: 0, diffTruncated: false
    };
    const allPaths = [...new Set(status.entries.flatMap(entry => [entry.path, entry.originalPath]).filter(Boolean))];
    coverage.changedPathCount = allPaths.length + status.invalidPathCount;
    coverage.unsupportedPathCount = status.invalidPathCount;
    const pathsToInspect = allPaths.slice(0, REVIEW_PATH_LIMIT);
    coverage.omittedPathCount = Math.max(0, allPaths.length - pathsToInspect.length);
    const eligible = [];
    for (const path of pathsToInspect) {
      if (!editableSourcePath(path) || containsSensitiveReviewMaterial(path)) { coverage.protectedPathCount += 1; continue; }
      let before;
      let after;
      try {
        before = readBaseReviewFile(directory, base, path);
        after = readCurrentReviewFile(directory, path);
      } catch {
        coverage.unsupportedPathCount += 1;
        continue;
      }
      if (before?.unsupported || after?.unsupported || (after?.content && /[\0\uFFFD]/.test(after.content)) || (before?.content && /[\0\uFFFD]/.test(before.content))) {
        coverage.unsupportedPathCount += 1;
        continue;
      }
      if (before?.partial || after?.partial) { coverage.truncatedFileCount += 1; continue; }
      if (containsSensitiveReviewMaterial(before?.content) || containsSensitiveReviewMaterial(after?.content)) {
        coverage.sensitiveContentCount += 1;
        continue;
      }
      if (before || after) eligible.push({ path, before, after });
      else coverage.unsupportedPathCount += 1;
    }
    const capturedIdentity = reviewEvidenceIdentity(eligible);
    const diff = eligible.map(item => capturedReviewPatch(item.path, item.before, item.after)).join('');
    const sanitizedDiff = sanitizeReviewText(diff);
    if (sanitizedDiff.length > REVIEW_DIFF_LIMIT) coverage.diffTruncated = true;
    coverage.includedPathCount = eligible.length;
    const accountedPathCount = coverage.includedPathCount + coverage.protectedPathCount + coverage.sensitiveContentCount
      + coverage.unsupportedPathCount + coverage.truncatedFileCount + coverage.omittedPathCount;
    coverage.unaccountedPathCount = Math.max(0, coverage.changedPathCount - accountedPathCount);
    coverage.complete = !coverage.protectedPathCount && !coverage.sensitiveContentCount && !coverage.unsupportedPathCount
      && !coverage.truncatedFileCount && !coverage.omittedPathCount && !coverage.unaccountedPathCount && !coverage.diffTruncated;
    coverage.note = coverage.complete
      ? 'Coverage is complete for the current eligible changed-file evidence.'
      : 'Coverage is incomplete: protected, sensitive, unsupported, oversized, or bounded evidence was omitted. Omitted content was not reviewed and this result cannot approve a required review.';
    const snippets = eligible.slice(0, 12).map(item => ({
      path: item.path,
      content: redactReviewText(item.after?.content ?? `[Deleted file. Prior content:]\n${item.before?.content || ''}`, 2_000),
      partial: false
    }));
    const finalStatus = reviewStatus(directory, base);
    const finalStateFingerprint = localReviewFingerprint(directory, base, finalStatus, run);
    if (finalStateFingerprint !== stateFingerprint) throw new Error('The branch or worktree changed while Orbit prepared review evidence. Retry the review.');
    const finalEligible = eligible.map(item => ({
      path: item.path,
      before: readBaseReviewFile(directory, base, item.path),
      after: readCurrentReviewFile(directory, item.path)
    }));
    if (reviewEvidenceIdentity(finalEligible) !== capturedIdentity) throw new Error('The exact review evidence changed while Orbit prepared it. Retry the review.');
    const lineCounts = Object.fromEntries(eligible.map(item => [item.path, String(item.after?.content ?? item.before?.content ?? '').split('\n').length]));
    const contextHash = createHash('sha256').update(JSON.stringify({
      prompt: run.prompt || '', gateStatus: run.gateStatus || '', gateMessage: run.gateMessage || '', gateChecks: run.gateChecks || {}
    })).digest('hex');
    const fingerprint = createHash('sha256').update(JSON.stringify({
      version: 5, base, branch: run.branch || null, headCommit: status.headCommit, headTree: status.headTree,
      evidenceManifestHash: capturedIdentity, contextHash, coverage
    })).digest('hex');
    return {
      fingerprint, evidenceManifestHash: capturedIdentity, evidenceHeadCommit: status.headCommit,
      evidenceHeadTree: status.headTree, files: eligible.map(item => item.path), lineCounts,
      snippets, diff: sanitizedDiff.slice(0, REVIEW_DIFF_LIMIT), coverage, checkSummary: safeReviewCheckSummary(run.gateChecks)
    };
  }
  function requiredReviewEligibility(run) {
    if (run?.review?.mode !== 'required') return { ok: true };
    let evidence;
    try { evidence = reviewEvidenceForRun(run); }
    catch (error) { return { ok: false, status: 409, error: `Required reviewer evidence is unavailable: ${error.message}` }; }
    if (run.review.status !== 'approved') return { ok: false, status: 409, error: 'A required independent review has not approved this run.' };
    if (!evidence.coverage.complete) return { ok: false, status: 409, error: 'Required reviewer evidence has incomplete coverage. Resolve or remove protected, sensitive, unsupported, or oversized changes before merging.' };
    if (run.review.evidenceManifestHash !== evidence.evidenceManifestHash) return { ok: false, status: 409, error: 'The exact reviewed file bytes or modes changed after approval. Run the reviewer again before merging.' };
    if (run.review.evidenceFingerprint !== evidence.fingerprint) return { ok: false, status: 409, error: 'The worktree changed after the required review. Run the reviewer again before merging.' };
    return { ok: true };
  }
  return { requiredReviewEligibility, reviewEvidenceForRun };
}
