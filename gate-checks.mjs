import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

// The checks that decide if a copy is ready.
// The big server still owns the helpers. This file only runs the checks.
export function createGateChecks(deps) {
  const {
    saveOwnedRun, cleanupRecordedSkillRuntime, reviewDependencyChanges, assertExecutionCurrent,
    createVerificationFingerprint, runBaseCommit, runProjectChecks, findPreviewDirectory,
    availablePreviewPort, previewCommand, attachPreviewDependencies, ownedSpawnOptions,
    restrictedExecutionEnv, registerOwnedExecutionChild, attachPreviewProcessObservers,
    waitForPreview, runVisualQA, EVIDENCE_DIR, ExecutionCancelledError, terminateExecutionEntry,
    unregisterOwnedExecutionChild, detachPreviewDependencies, verificationMatches, removeOrbitLinks,
    changedFiles, completionGatePolicy, verificationExcludedPaths, notifyMac, RUNS_DIR, launchProviderRun
  } = deps;

async function runCompletionGateChecks(run, project, gateLinks, execution) {
  if (!run.worktreePath || !existsSync(run.worktreePath)) {
    run.gateStatus = 'needs_attention';
    run.gateChecks = { build: 'skipped', tests: 'skipped', visualQA: 'skipped' };
    run.status = 'awaiting_review';
    run.gateMessage = 'Completion Gate could not verify this run because its isolated worktree is missing.';
    saveOwnedRun(run, execution.entry);
    return { state: 'failed', reason: 'missing_worktree' };
  }

  const skillCleanup = cleanupRecordedSkillRuntime(run);
  if (!skillCleanup.ok) {
    run.gateStatus = 'needs_attention';
    run.gateChecks = { build: 'skipped', tests: 'skipped', visualQA: 'skipped' };
    run.status = 'awaiting_review';
    run.gateMessage = `Orbit refused to verify this run because its temporary skill runtime changed or could not be removed: ${skillCleanup.error}`;
    delete run.verification;
    saveOwnedRun(run, execution.entry);
    return { state: 'failed', reason: 'skill_runtime_cleanup' };
  }
  saveOwnedRun(run, execution.entry);

  if (await reviewDependencyChanges(run, project, execution) === 'paused') {
    assertExecutionCurrent(run.id, execution.entry);
    return { state: 'awaiting_approval' };
  }
  assertExecutionCurrent(run.id, execution.entry);

  // Capture the exact merge-eligible content before running any repository
  // command. A green build is not authoritative if that build rewrites source,
  // manifests, lockfiles, or an agent-authored untracked file on its way out.
  // Previously recorded artifacts are deliberately cleared so an old filename
  // can never become a permanent evidence exclusion on a later verification.
  run.gateArtifacts = [];
  const contentEvidencePolicy = { purpose: 'completion-gate-eligible-content', version: 1 };
  const contentEvidenceExclusions = [...new Set((run.orbitInstallDirs || []).map(path => String(path || '')).filter(Boolean))];
  const preCheckEvidence = createVerificationFingerprint({
    directory: run.worktreePath,
    baseCommit: runBaseCommit(run, project),
    excludedPaths: contentEvidenceExclusions,
    policy: contentEvidencePolicy
  });

  const checkResults = await runProjectChecks(run, project, gateLinks, execution);
  assertExecutionCurrent(run.id, execution.entry);
  const rollup = kind => {
    const items = checkResults.filter(check => check.kind === kind || (kind === 'build' && check.kind === 'prepare'));
    if (items.some(check => check.status === 'failed')) return 'failed';
    return items.some(check => check.status === 'passed') ? 'passed' : 'skipped';
  };
  const buildPassed = rollup('build') !== 'failed';
  const testPassed = rollup('test') !== 'failed';
  const missingToolChecks = checkResults.filter(check => check.status === 'skipped' && /not installed/i.test(check.note || ''));
  let gatePassed = buildPassed && testPassed && missingToolChecks.length === 0;
  let visualQAResult = null;

  // Run Autonomous Visual QA if build and tests passed and there is a runnable app
  const previewDir = findPreviewDirectory(run.worktreePath);
  if (gatePassed && previewDir) {
    let tempPreview = null;
    try {
      const port = await availablePreviewPort();
      const command = previewCommand(previewDir, port);
      const dependencyLinks = attachPreviewDependencies(previewDir, project.repoPath);
      const child = spawn(command.command, command.args, ownedSpawnOptions({
        cwd: previewDir,
        env: restrictedExecutionEnv({ PORT: String(port) }),
        stdio: ['ignore', 'pipe', 'pipe']
      }));
      registerOwnedExecutionChild(execution.runId, execution.entry, child);
      tempPreview = {
        process: child,
        url: `http://127.0.0.1:${port}`,
        source: 'completion_gate_qa',
        runId: run.id,
        startedAt: new Date().toISOString(),
        log: '',
        dependencyLinks
      };
      attachPreviewProcessObservers(tempPreview);

      await waitForPreview(tempPreview, 15000);
      assertExecutionCurrent(run.id, execution.entry);
      visualQAResult = await runVisualQA({
        previewUrl: tempPreview.url,
        runId: run.id,
        evidenceDir: EVIDENCE_DIR
      });
      assertExecutionCurrent(run.id, execution.entry);
      if (visualQAResult.status === 'failed') {
        gatePassed = false;
      }
    } catch (err) {
      if (err.name === 'AbortError' || execution.entry.controller.signal.aborted) throw new ExecutionCancelledError();
      visualQAResult = {
        status: 'failed',
        summary: `Visual QA failed to verify app preview: ${err.message}`,
        error: err.message
      };
      gatePassed = false;
    } finally {
      if (tempPreview?.process && tempPreview.process.exitCode === null) await terminateExecutionEntry({ child: tempPreview.process, children: new Set([tempPreview.process]), accepting: false, processGroup: process.platform !== 'win32' }, { graceMs: 250, forceMs: 500 });
      await unregisterOwnedExecutionChild(execution.runId, execution.entry, tempPreview?.process);
      detachPreviewDependencies(tempPreview?.dependencyLinks);
    }
  }

  // Dependency links are Orbit-owned process aids, not reviewed content. They
  // must be gone before taking the post-check evidence snapshot.
  detachPreviewDependencies(gateLinks);
  gateLinks.length = 0;
  assertExecutionCurrent(run.id, execution.entry);
  try {
    const postCheckEvidence = createVerificationFingerprint({
      directory: run.worktreePath,
      baseCommit: runBaseCommit(run, project),
      excludedPaths: contentEvidenceExclusions,
      policy: contentEvidencePolicy
    });
    if (!verificationMatches(preCheckEvidence, postCheckEvidence)) {
      checkResults.push({
        directory: '.',
        ecosystem: 'orbit',
        kind: 'integrity',
        command: 'eligible-content integrity check',
        status: 'failed',
        output: 'A build, test, preparation, or preview command changed merge-eligible project content after verification began. Orbit refused to approve evidence for a moving source tree.'
      });
      gatePassed = false;
    }
  } catch (error) {
    checkResults.push({
      directory: '.',
      ecosystem: 'orbit',
      kind: 'integrity',
      command: 'eligible-content integrity check',
      status: 'failed',
      output: `Orbit could not prove that project content stayed unchanged: ${error.message}`
    });
    gatePassed = false;
  }

  const failedChecks = checkResults.filter(check => check.status === 'failed');
  const checkFailureText = failedChecks.map(check => `${check.command} (in ${check.directory}) failed:\n${check.output || ''}`).join('\n\n').slice(-3000);

  // Preparation only establishes prerequisites. It can block the gate when it
  // fails, but it can never be the positive evidence that marks code verified.
  const meaningfulPassed = checkResults.some(check => ['build', 'test'].includes(check.kind) && check.status === 'passed') || visualQAResult?.status === 'passed';
  if (gatePassed && !meaningfulPassed) {
    run.gateStatus = 'needs_attention';
    run.status = 'awaiting_review';
    run.gateChecks = { build: rollup('build'), tests: rollup('test'), visualQA: visualQAResult ? visualQAResult.status : 'none', checks: checkResults, errorCount: 0, attempts: run.autoRepairAttempts || 0 };
    run.gateMessage = 'Completion Gate found no executable build, test, or visual check. Orbit did not mark this run verified; inspect it manually or add a project check and verify again.';
    delete run.verification;
    saveOwnedRun(run, execution.entry);
    return { state: 'failed', reason: 'nothing_verified' };
  }
  if (missingToolChecks.length) {
    run.gateStatus = 'needs_attention';
    run.status = 'awaiting_review';
    run.gateChecks = { build: rollup('build'), tests: rollup('test'), visualQA: visualQAResult ? visualQAResult.status : 'none', checks: checkResults, errorCount: missingToolChecks.length, attempts: run.autoRepairAttempts || 0 };
    run.gateMessage = `Completion Gate could not run required tooling: ${missingToolChecks.map(check => check.note).join('; ')}. Install the tool, then verify again.`;
    delete run.verification;
    saveOwnedRun(run, execution.entry);
    return { state: 'failed', reason: 'missing_tool' };
  }

  if (gatePassed) {
    run.gateStatus = 'verified_ready';
    run.status = 'awaiting_review';
    run.gateChecks = {
      build: rollup('build'),
      tests: rollup('test'),
      visualQA: visualQAResult ? visualQAResult.status : (previewDir ? 'skipped' : 'none'),
      checks: checkResults,
      errorCount: 0,
      attempts: run.autoRepairAttempts || 0
    };
    if (visualQAResult) {
      run.visualQA = visualQAResult;
      if (visualQAResult.hasScreenshots) {
        run.desktopScreenshot = `/api/runs/${run.id}/evidence/desktop`;
        run.mobileScreenshot = `/api/runs/${run.id}/evidence/mobile`;
      }
    }
    const ran = checkResults.filter(check => check.status === 'passed');
    const skipped = checkResults.filter(check => check.status === 'skipped' && check.note);
    run.gateMessage = ran.length
      ? `Completion Gate passed: ${ran.map(check => check.command).join(', ')}${visualQAResult?.status === 'passed' ? ', and visual QA' : ''} succeeded. Ready for executive approval.`
      : visualQAResult?.status === 'passed' ? 'Completion Gate passed visual QA. No build or test commands were found to run.' : 'No build or test checks were found for this project, so nothing was verified automatically. Review the changes carefully.';
    if (skipped.length) run.gateMessage += ` Skipped: ${skipped.map(check => `${check.command} (${check.note})`).join('; ')}.`;
    // Temporary dependency links are never part of approved evidence.
    detachPreviewDependencies(gateLinks);
    gateLinks.length = 0;
    removeOrbitLinks(run.worktreePath);
    assertExecutionCurrent(run.id, execution.entry);
    run.changedFiles = changedFiles(run.worktreePath);
    const policy = completionGatePolicy(run);
    run.verification = {
      ...createVerificationFingerprint({
        directory: run.worktreePath,
        baseCommit: runBaseCommit(run, project),
        excludedPaths: verificationExcludedPaths(run),
        policy
      }),
      policy,
      verifiedAt: new Date().toISOString()
    };
    saveOwnedRun(run, execution.entry);
    notifyMac('Orbit', `Completion Gate verified: ${project.name} is ready for review.`);
    return { state: 'ready' };
  }

  const attempts = (run.autoRepairAttempts || 0) + 1;
  run.autoRepairAttempts = attempts;
  const failureReason = checkFailureText ||
                        (visualQAResult?.summary ? `${visualQAResult.summary}${visualQAResult.pageErrors?.length ? `\nRuntime errors:\n${visualQAResult.pageErrors.join('\n')}` : ''}` : '') ||
                        'Build, test, or visual inspection check failed.';

  if (attempts <= 2 && run.executionMode === 'code') {
    run.gateStatus = 'repairing';
    run.gateMessage = `Completion Gate caught verification failure (Auto-repair attempt ${attempts}/2). Instructing ${run.provider} to fix.`;
    run.status = 'running';
    saveOwnedRun(run, execution.entry);

    const repairInstruction = `[AUTOMATIC COMPLETION GATE FAILURE - ATTEMPT ${attempts}/2]\nYour changes caused the verification checks to fail with the following error:\n\n${failureReason}\n\nPlease inspect the error, fix the failing code/imports/runtime error immediately, and ensure the project builds and runs cleanly without blank screens or exceptions.`;
    appendFileSync(join(RUNS_DIR, `${run.id}.log`), `\nORBIT_COMPLETION_GATE_REPAIR (Attempt ${attempts}):\n${repairInstruction}\n`);
    launchProviderRun(run, project, repairInstruction);
    return { state: 'repairing', attempts };
  } else {
    run.gateStatus = 'needs_attention';
    run.status = 'awaiting_review';
    run.gateChecks = {
      build: rollup('build'),
      tests: rollup('test'),
      visualQA: visualQAResult ? visualQAResult.status : 'skipped',
      checks: checkResults,
      attempts,
      error: failureReason.slice(-600)
    };
    if (visualQAResult) {
      run.visualQA = visualQAResult;
      if (visualQAResult.hasScreenshots) {
        run.desktopScreenshot = `/api/runs/${run.id}/evidence/desktop`;
        run.mobileScreenshot = `/api/runs/${run.id}/evidence/mobile`;
      }
    }
    run.gateMessage = attempts > 2
      ? 'Completion Gate failed after 2 automatic repair attempts. Flagged for human review.'
      : 'Completion Gate caught verification errors. Flagged for human review.';
    saveOwnedRun(run, execution.entry);
    notifyMac('Orbit', `Completion Gate flagged ${project.name} as needing human attention.`);
    return { state: 'failed', attempts };
  }
}

  return { runCompletionGateChecks };
}
