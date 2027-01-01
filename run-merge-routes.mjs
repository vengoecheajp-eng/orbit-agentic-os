// Extracted from server.mjs. Shared server state is passed in explicitly.
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mergeEligibility } from './run-safety.mjs';
import { deactivateExecution, terminateExecutionEntry } from './execution-ownership.mjs';
import { createVerificationFingerprint, verificationMatches } from './verification-fingerprint.mjs';
import { ORBIT_LINK_NAMES } from './preview-room.mjs';
import { calculateRealProgress } from './home-cards.mjs';
import { isInternalTask } from './trigger-cards.mjs';
import { validStoredHeadRef } from './head-ref.mjs';
import { isGitRepo } from './tool-check.mjs';

export function registerRunMergeRoutes({ activeProcesses, app, appendCompletedFeatureToMemory, changedFiles, committedOrbitLinks, completionGatePolicy, exclusiveRunMutation, finalizeDiscardArtifacts, getProjectMemoryPath, getRun, markMergeRecoveryRequired, mergeGit, mergeSnapshotMatches, notifyMac, persistedExecutionEntry, persistedSkillRuntimeExists, readProjectMemory, readProjects, rejectUnsafeExecutionLifecycle, releaseExecution, removeOrbitLinks, repositoryGitPolicyViolations, repositoryMergeSnapshot, repositoryStatusSnapshot, requiredReviewEligibility, resolveReviewBase, resolveSafeGitContext, reviewManifestForTree, saveRun, snapshotWorktreeTree, treePathObject, unreleasedExecutionOwner, verificationExcludedPaths, writeProjects }) {
app.post('/api/runs/:id/merge', exclusiveRunMutation, (req, res) => {
  const run = getRun(req.params.id);
  if (rejectUnsafeExecutionLifecycle(res, run)) return;
  if (persistedSkillRuntimeExists(run)) return res.status(409).json({ error: 'A temporary Orbit skill runtime is still present in this worktree. Re-verify the run so Orbit can remove it safely before merging.', reverify: true });
  const eligibility = mergeEligibility(run);
  if (!eligibility.ok) return res.status(eligibility.status).json({ error: eligibility.error, gateStatus: run?.gateStatus || 'unverified', gateChecks: run?.gateChecks || {} });
  const project = readProjects().find(p => p.id === run.projectId);
  if (!project || !isGitRepo(project.repoPath)) return res.status(400).json({ error: 'Invalid repository.' });
  if (!existsSync(run.worktreePath)) return res.status(409).json({ error: 'The isolated worktree no longer exists. Re-run the task before merging.' });

  try {
    const memoryPathBeforeMerge = getProjectMemoryPath(project);
    let preservedProjectMemory = existsSync(memoryPathBeforeMerge) ? readProjectMemory(project) : null;
    const gitPolicy = repositoryGitPolicyViolations(project.repoPath);
    const mergeDriverKeys = [...new Set(gitPolicy.filter(item => /^merge\..*\.driver$/.test(item.key)).map(item => item.key))];
    if (mergeDriverKeys.length) {
      return res.status(409).json({
        error: 'Custom merge drivers are disabled for Orbit approvals. Remove them, then re-verify.',
        unsafeGitKeys: [...new Set(gitPolicy.map(item => item.key))],
        mergeDriverKeys
      });
    }
    // Every merge command below pins both metadata and worktree explicitly and
    // runs with hooks, fsmonitor, credentials, global attributes and external
    // diffs disabled. This safely contains repository filters/core.worktree
    // settings while still refusing executable merge drivers, which Git's
    // merge machinery itself could invoke.
    const mainGitContext = resolveSafeGitContext(project.repoPath, { allowUnsafeConfig: true });
    const worktreeGitContext = resolveSafeGitContext(run.worktreePath, { allowUnsafeConfig: true });
    const mainGit = (args, options = {}) => mergeGit(project.repoPath, args, { ...options, gitContext: mainGitContext });
    const worktreeGit = (args, options = {}) => mergeGit(run.worktreePath, args, { ...options, gitContext: worktreeGitContext });
    const worktreeBranch = worktreeGit(['branch', '--show-current']);
    if (worktreeBranch.status !== 0 || worktreeBranch.stdout.trim() !== run.branch) return res.status(409).json({ error: 'The isolated worktree no longer matches the recorded Orbit branch.' });

    // Required-review drift is the most specific trust-boundary failure and
    // must be reported before unrelated local main state. Re-check it again
    // immediately before staging below to close the approval race window.
    const earlyReviewEligibility = requiredReviewEligibility(run);
    if (!earlyReviewEligibility.ok) {
      return res.status(earlyReviewEligibility.status).json({ error: earlyReviewEligibility.error, review: run.review || null });
    }
    const earlyReviewHeadCommit = worktreeGit(['rev-parse', '--verify', 'HEAD^{commit}']);
    const earlyReviewHeadTree = worktreeGit(['rev-parse', '--verify', 'HEAD^{tree}']);
    if (run.review?.mode === 'required'
      && (earlyReviewHeadCommit.status !== 0 || earlyReviewHeadTree.status !== 0
        || earlyReviewHeadCommit.stdout.trim() !== run.review.evidenceHeadCommit
        || earlyReviewHeadTree.stdout.trim() !== run.review.evidenceHeadTree)) {
      return res.status(409).json({ error: 'The Orbit branch changed after independent review. Run the reviewer again before merging.', review: run.review });
    }

    const currentBranch = mainGit(['branch', '--show-current']).stdout.trim();
    const remoteHead = mainGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    const defaultBranch = project.defaultBranch || (remoteHead.status === 0 ? remoteHead.stdout.trim().replace(/^origin\//, '') : 'main');
    if (currentBranch !== defaultBranch) return res.status(409).json({ error: `Switch the repository to ${defaultBranch} before approving this merge. Current branch: ${currentBranch || 'detached HEAD'}.` });
    const targetRef = `refs/heads/${currentBranch}`;
    const branchRef = `refs/heads/${run.branch}`;
    if (!validStoredHeadRef(targetRef) || !validStoredHeadRef(branchRef)) return res.status(409).json({ error: 'Orbit refused an unsafe Git branch reference.' });

    const targetHead = mainGit(['rev-parse', '--verify', `${targetRef}^{commit}`]);
    if (targetHead.status !== 0 || targetHead.stdout.trim() !== run.verification.baseCommit) {
      return res.status(409).json({ error: 'The target branch changed after verification. Re-verify this worktree against the current main branch before merging.', reverify: true });
    }
    const preexistingLinkedPaths = committedOrbitLinks(project.repoPath, currentBranch, run.branch);
    if (preexistingLinkedPaths.length) {
      return res.status(409).json({ error: `This run's branch commits a linked ${preexistingLinkedPaths.join(', ')}. Remove it from ${run.branch} before merging.`, linkedPaths: preexistingLinkedPaths });
    }

    let preMergeSnapshot;
    try { preMergeSnapshot = repositoryMergeSnapshot(project.repoPath, mainGitContext); }
    catch (error) {
      if (error.code === 'ORBIT_DIRTY_MAIN') return res.status(409).json({ error: error.message, dirtyFiles: error.dirtyFiles });
      throw error;
    }

    const upstream = mainGit(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']);
    if (upstream.status === 0) {
      const divergence = mainGit(['rev-list', '--left-right', '--count', `${targetRef}...${upstream.stdout.trim()}`]);
      const [, behind = 0] = divergence.stdout.trim().split(/\s+/).map(Number);
      if (divergence.status === 0 && behind > 0) return res.status(409).json({ error: `The ${defaultBranch} branch is ${behind} commit${behind === 1 ? '' : 's'} behind its upstream. Pull or synchronize before merging.`, behindCount: behind });
    }

    // Orbit links the main repo's node_modules/.env.local into worktrees for
    // builds and previews. A `node_modules/` ignore rule does not match a
    // symlink, so remove them and exclude them before staging anything.
    removeOrbitLinks(run.worktreePath);
    const reviewEligibility = requiredReviewEligibility(run);
    if (!reviewEligibility.ok) {
      return res.status(reviewEligibility.status).json({ error: reviewEligibility.error, review: run.review || null });
    }
    const reviewHeadCommit = worktreeGit(['rev-parse', '--verify', 'HEAD^{commit}']);
    const reviewHeadTree = worktreeGit(['rev-parse', '--verify', 'HEAD^{tree}']);
    if (run.review?.mode === 'required'
      && (reviewHeadCommit.status !== 0 || reviewHeadTree.status !== 0
        || reviewHeadCommit.stdout.trim() !== run.review.evidenceHeadCommit
        || reviewHeadTree.stdout.trim() !== run.review.evidenceHeadTree)) {
      return res.status(409).json({ error: 'The Orbit branch changed after independent review. Run the reviewer again before merging.', review: run.review });
    }
    let reviewedSnapshotTree = null;
    if (run.review?.mode === 'required') {
      // Build the merge tree from raw reviewed bytes in a temporary index.
      // This never runs repository filters/hooks and never mutates the live
      // worktree index. The independent-review manifest is the authority for
      // current content in this path.
      const reviewedHeadCommit = worktreeGit(['rev-parse', '--verify', 'HEAD^{commit}']);
      if (reviewedHeadCommit.status !== 0) throw new Error('The reviewed Orbit branch no longer resolves.');
      const excludedPaths = [...new Set([
        ...(run.verification.excludedPaths || verificationExcludedPaths(run)),
        ...(run.orbitInstallDirs || []),
        ...(run.gateArtifacts || [])
      ].map(path => String(path || '')).filter(Boolean))];
      const snapshot = snapshotWorktreeTree(run.worktreePath, reviewedHeadCommit.stdout.trim(), excludedPaths);
      reviewedSnapshotTree = snapshot.tree;
      const reviewBase = resolveReviewBase(run.worktreePath, run.baseCommit);
      const snapshotManifest = reviewManifestForTree(run.worktreePath, reviewBase, reviewedSnapshotTree);
      if (snapshotManifest.hash !== run.review.evidenceManifestHash) {
        return res.status(409).json({ error: 'The isolated merge snapshot does not match the exact files and modes approved by the independent reviewer. Run the reviewer again.', review: run.review });
      }
      const currentHeadTree = worktreeGit(['rev-parse', '--verify', 'HEAD^{tree}']);
      if (currentHeadTree.status !== 0) throw new Error('The reviewed Orbit branch tree no longer resolves.');
      if (currentHeadTree.stdout.trim() !== reviewedSnapshotTree) {
        const reviewedCommit = worktreeGit(['commit-tree', reviewedSnapshotTree, '-p', reviewedHeadCommit.stdout.trim(), '-m', `orbit: approve reviewed run ${run.id}`]);
        if (reviewedCommit.status !== 0 || !/^[a-f0-9]{40,64}$/i.test(reviewedCommit.stdout.trim())) {
          throw new Error(reviewedCommit.stderr || 'Could not construct the exact reviewed branch commit.');
        }
        const advanceReviewedBranch = worktreeGit(['update-ref', branchRef, reviewedCommit.stdout.trim(), reviewedHeadCommit.stdout.trim()]);
        if (advanceReviewedBranch.status !== 0) {
          return res.status(409).json({ error: 'The Orbit branch changed while the reviewed snapshot was being committed. Run the reviewer again.', review: run.review });
        }
      }
      run.changedFiles = snapshot.paths.slice(0, 50);
    } else {
      run.changedFiles = changedFiles(run.worktreePath);
      let verifiedNow;
      try {
        verifiedNow = createVerificationFingerprint({
          directory: run.worktreePath,
          baseCommit: run.verification.baseCommit,
          excludedPaths: run.verification.excludedPaths || verificationExcludedPaths(run),
          policy: run.verification.policy || completionGatePolicy(run)
        });
      } catch (error) {
        if (error.code === 'ORBIT_VERIFICATION_LIMIT') return res.status(409).json({ error: error.message, reverify: true });
        throw error;
      }
      if (!verificationMatches(run.verification, verifiedNow)) {
        return res.status(409).json({ error: 'The verified worktree content changed after Completion Gate. Re-verify it before merging.', reverify: true });
      }
      const worktreeStatus = repositoryStatusSnapshot(run.worktreePath, worktreeGitContext);
      if (worktreeStatus.records.length) {
        const excluded = [...ORBIT_LINK_NAMES.map(name => `:(exclude,glob)**/${name}`), ...[...(run.orbitInstallDirs || []), ...(run.gateArtifacts || [])].map(path => `:(exclude,literal)${path}`)];
        const staged = worktreeGit(['add', '-A', '--', '.', ...excluded]);
        if (staged.status !== 0) throw new Error(staged.stderr || 'Could not stage the verified changes.');
        const stagedTree = worktreeGit(['write-tree']);
        if (stagedTree.status !== 0 || stagedTree.stdout.trim() !== run.verification.finalTreeHash) {
          return res.status(409).json({ error: 'The staged tree does not match the content approved by Completion Gate. Re-verify before merging.', reverify: true });
        }
        // Only excluded link changes may remain; there is nothing to commit then.
        const hasStaged = worktreeGit(['diff', '--cached', '--quiet']).status === 1;
        if (hasStaged) {
          const committed = worktreeGit(['commit', '--no-verify', '-m', `orbit: approve run ${run.id}`]);
          if (committed.status !== 0) throw new Error(committed.stderr || 'Could not commit the verified changes on the Orbit branch.');
          const committedTree = worktreeGit(['rev-parse', '--verify', 'HEAD^{tree}']);
          if (committedTree.status !== 0 || committedTree.stdout.trim() !== run.verification.finalTreeHash) throw new Error('The committed tree differs from the verified content. Orbit stopped before merging main.');
        }
      }
    }

    const finalBranchTree = worktreeGit(['rev-parse', '--verify', 'HEAD^{tree}']);
    const expectedBranchTree = reviewedSnapshotTree || run.verification.finalTreeHash;
    if (finalBranchTree.status !== 0 || finalBranchTree.stdout.trim() !== expectedBranchTree) {
      return res.status(409).json({ error: 'The branch tree no longer matches the content approved by Completion Gate. Re-verify before merging.', reverify: true });
    }
    if (run.review?.mode === 'required') {
      const reviewBase = resolveReviewBase(run.worktreePath, run.baseCommit);
      const stagedManifest = reviewManifestForTree(run.worktreePath, reviewBase, finalBranchTree.stdout.trim());
      if (stagedManifest.hash !== run.review.evidenceManifestHash) {
        return res.status(409).json({ error: 'The isolated merge snapshot does not match the exact files and modes approved by the independent reviewer. Run the reviewer again.', review: run.review });
      }
    }

    const branchCommitResult = mainGit(['rev-parse', '--verify', `${branchRef}^{commit}`]);
    if (branchCommitResult.status !== 0) return res.status(409).json({ error: 'The verified Orbit branch no longer exists.' });
    const branchCommit = branchCommitResult.stdout.trim();
    const commitsAhead = mainGit(['rev-list', '--count', `${run.verification.baseCommit}..${branchCommit}`]);
    if (commitsAhead.status !== 0 || Number(commitsAhead.stdout.trim()) < 1) return res.status(409).json({ error: 'This run contains no code changes to merge.' });

    const linkedPaths = committedOrbitLinks(project.repoPath, currentBranch, run.branch);
    if (linkedPaths.length) return res.status(409).json({ error: `This run's branch commits a linked ${linkedPaths.join(', ')}. Remove it from ${run.branch} before merging.`, linkedPaths });

    const mergeCheck = mainGit(['merge-tree', '--write-tree', run.verification.baseCommit, branchCommit]);
    if (mergeCheck.status !== 0) {
      const output = ((mergeCheck.stdout || '') + '\n' + (mergeCheck.stderr || '')).trim();
      const conflictingFiles = output.split('\n')
        .filter(line => line.includes('CONFLICT') || line.includes('conflict in'))
        .map(line => line.replace(/^.*?conflict in\s*/i, '').replace(/^.*?CONFLICT\s*(\(.*?\))?:\s*/i, '').trim())
        .filter(Boolean);
      return res.status(409).json({
        error: 'Merge conflict detected. Cannot merge automatically into main without overwriting conflicting changes.',
        hasConflicts: true,
        conflictingFiles: conflictingFiles.length ? [...new Set(conflictingFiles)] : undefined,
        conflictDetails: output.slice(0, 1000)
      });
    }

    const mergeTreeHash = String(mergeCheck.stdout || '').split(/\s+/).find(value => /^[0-9a-f]{40,64}$/i.test(value));
    if (!mergeTreeHash) throw new Error('Git did not return the verified merge tree.');
    const memoryBefore = treePathObject(project.repoPath, mainGitContext, run.verification.baseCommit, 'PROJECT_MEMORY.md');
    const memoryAfter = treePathObject(project.repoPath, mainGitContext, mergeTreeHash, 'PROJECT_MEMORY.md');
    if (memoryBefore !== memoryAfter) return res.status(409).json({ error: 'Project Brain is control-plane state and cannot be changed by an agent merge. Revert PROJECT_MEMORY.md in the worktree and re-verify.', reverify: true });
    const mergeCommitResult = mainGit(['commit-tree', mergeTreeHash, '-p', run.verification.baseCommit, '-p', branchCommit, '-m', `orbit: merge ${run.id}`]);
    if (mergeCommitResult.status !== 0) throw new Error(mergeCommitResult.stderr || 'Could not construct the verified merge commit.');
    const mergeCommit = mergeCommitResult.stdout.trim();

    const targetImmediatelyBeforeMerge = mainGit(['rev-parse', '--verify', `${targetRef}^{commit}`]);
    const branchImmediatelyBeforeMerge = mainGit(['rev-parse', '--verify', `${branchRef}^{commit}`]);
    if (targetImmediatelyBeforeMerge.status !== 0
      || branchImmediatelyBeforeMerge.status !== 0
      || targetImmediatelyBeforeMerge.stdout.trim() !== run.verification.baseCommit
      || branchImmediatelyBeforeMerge.stdout.trim() !== branchCommit) {
      return res.status(409).json({ error: 'A Git reference changed during approval. Orbit did not update the target branch; verify again.', reverify: true });
    }
    const mainStateImmediatelyBeforeMerge = mergeSnapshotMatches(project.repoPath, preMergeSnapshot, mainGitContext);
    if (!mainStateImmediatelyBeforeMerge.ok) {
      // Project Brain is explicitly control-plane state, not agent merge
      // content. Accept a concurrent Brain-only edit by rebasing the recovery
      // snapshot to its newly bounded/hash-verified bytes; any staged/index or
      // non-Brain working-tree change still fails closed.
      let refreshedMainSnapshot = null;
      try { refreshedMainSnapshot = repositoryMergeSnapshot(project.repoPath, mainGitContext); }
      catch { /* handled by the rejection below */ }
      if (!refreshedMainSnapshot || refreshedMainSnapshot.indexTree !== preMergeSnapshot.indexTree) {
        return res.status(409).json({ error: 'The main index, working tree, or Project Brain changed during approval. Orbit did not update the branch.', reverify: true });
      }
      preMergeSnapshot = refreshedMainSnapshot;
      preservedProjectMemory = existsSync(memoryPathBeforeMerge) ? readProjectMemory(project) : null;
    }

    // This fsynced intent is the write-ahead record for the compare-and-swap.
    // A restart can distinguish "CAS never happened" from "ref advanced but
    // materialization is incomplete" without guessing or forcing any files.
    run.mergeIntent = {
      version: 1,
      phase: 'prepared',
      targetRef,
      branchRef,
      previousCommit: run.verification.baseCommit,
      branchCommit,
      mergeCommit,
      mergeTreeHash,
      preMergeSnapshot,
      gitContext: mainGitContext,
      preservedProjectMemory,
      preparedAt: new Date().toISOString()
    };
    saveRun(run);

    const update = mainGit(['update-ref', targetRef, mergeCommit, run.verification.baseCommit]);
    if (update.status !== 0) {
      const observed = mainGit(['rev-parse', '--verify', `${targetRef}^{commit}`]);
      const unchanged = observed.status === 0
        && observed.stdout.trim() === run.verification.baseCommit
        && mergeSnapshotMatches(project.repoPath, preMergeSnapshot, mainGitContext).ok;
      if (unchanged) {
        delete run.mergeIntent;
        saveRun(run);
        return res.status(409).json({ error: 'The target branch could not be advanced by compare-and-swap. Nothing changed; verify and retry.', reverify: true });
      }
      markMergeRecoveryRequired(run, 'The target branch changed while Orbit attempted the compare-and-swap. Orbit did not overwrite it; inspect the concurrent change before retrying.', {
        observedTargetCommit: observed.status === 0 ? observed.stdout.trim() : null
      });
      return res.status(409).json({ error: run.error, recoveryRequired: true });
    }
    run.status = 'merged_pending_refresh';
    run.gateStatus = 'needs_attention';
    run.mergeIntent.phase = 'ref_advanced';
    run.mergeIntent.refAdvancedAt = new Date().toISOString();
    saveRun(run);

    // Two-tree materialization refuses paths with concurrent local edits. A
    // forced reset is deliberately forbidden here because it can overwrite a
    // change created in the narrow window after the final status snapshot.
    const refreshWorktree = mainGit(['read-tree', '-u', '-m', run.verification.baseCommit, mergeCommit]);
    const materializedState = refreshWorktree.status === 0
      ? mergeSnapshotMatches(project.repoPath, preMergeSnapshot, mainGitContext, { indexTree: mergeTreeHash })
      : { ok: false, error: refreshWorktree.stderr?.trim() || 'Git could not materialize the merge tree.' };
    const materializedRef = mainGit(['rev-parse', '--verify', `${targetRef}^{commit}`]);
    if (!materializedState.ok || materializedRef.status !== 0 || materializedRef.stdout.trim() !== mergeCommit) {
      const rollback = mainGit(['update-ref', targetRef, run.verification.baseCommit, mergeCommit]);
      if (rollback.status === 0) {
        // Undo any partial index/worktree transition without force. Even if
        // Git reports an error, the exact snapshot check below is authoritative.
        mainGit(['read-tree', '-u', '-m', mergeCommit, run.verification.baseCommit]);
        const rolledBackRef = mainGit(['rev-parse', '--verify', `${targetRef}^{commit}`]);
        const rolledBackState = mergeSnapshotMatches(project.repoPath, preMergeSnapshot, mainGitContext);
        if (rolledBackRef.status === 0 && rolledBackRef.stdout.trim() === run.verification.baseCommit && rolledBackState.ok) {
          run.status = 'awaiting_review';
          run.gateStatus = 'verified_ready';
          run.error = 'Orbit could not safely materialize the merge, and proved that the target ref, index, working tree, and Project Brain returned to their exact pre-merge snapshot.';
          delete run.mergeIntent;
          delete run.mergeRecovery;
          saveRun(run);
          return res.status(409).json({ error: run.error, rolledBack: true });
        }
        markMergeRecoveryRequired(run, 'Orbit rolled the target ref back, but could not prove that the index and working tree exactly match their pre-merge snapshot. No force reset was attempted.', {
          refRolledBack: true,
          observedState: rolledBackState.current || rolledBackState.error
        });
      } else {
        markMergeRecoveryRequired(run, 'The verified merge ref advanced, but Orbit could not safely materialize it or compare-and-swap the ref back. Manual recovery is required.', {
          refRolledBack: false,
          observedState: materializedState.current || materializedState.error
        });
      }
      return res.status(202).json({ ok: false, status: run.status, mergeCommit, error: run.error, recoveryRequired: true });
    }

    run.mergeIntent.phase = 'materialized';
    run.mergeIntent.materializedAt = new Date().toISOString();
    saveRun(run);

    const worktreeCleanup = mainGit(['worktree', 'remove', run.worktreePath, '--force']);
    const branchCleanup = mainGit(['branch', '-d', run.branch]);
    run.status = 'merged';
    run.gateStatus = 'verified_ready';
    run.mergedAt = new Date().toISOString();
    run.cleanupPending = worktreeCleanup.status !== 0 || branchCleanup.status !== 0;
    if (run.cleanupPending) run.cleanupError = `${worktreeCleanup.stderr || ''}\n${branchCleanup.stderr || ''}`.trim().slice(-1000);
    else delete run.cleanupError;
    delete run.mergeIntent;
    delete run.mergeRecovery;
    saveRun(run);
    appendCompletedFeatureToMemory(project, run);

    let completedTaskTitle = null;
    let nextTask = null;
    try {
      const projects = readProjects();
      const targetProject = projects.find(p => p.id === project.id);
      if (targetProject && Array.isArray(targetProject.tasks)) {
        let targetIndex = typeof run.taskIndex === 'number' ? run.taskIndex : -1;
        if (targetIndex < 0 || targetIndex >= targetProject.tasks.length) {
          targetIndex = targetProject.tasks.findIndex(t => {
            const title = Array.isArray(t) ? t[0] : t?.title;
            return title && (run.taskTitle === title || (run.prompt && run.prompt.toLowerCase().includes(title.toLowerCase())));
          });
        }
        if (targetIndex >= 0 && targetProject.tasks[targetIndex]) {
          const task = targetProject.tasks[targetIndex];
          if (Array.isArray(task)) {
            task[2] = true;
            task[1] = 'Completed';
            completedTaskTitle = task[0];
          } else if (task && typeof task === 'object') {
            task.completed = true;
            task.due = 'Completed';
            completedTaskTitle = task.title;
          }
          targetProject.progress = calculateRealProgress(targetProject);
          const nextIndex = targetProject.tasks.findIndex(t => !isInternalTask(t) && (Array.isArray(t) ? !t[2] : !t.completed));
          if (nextIndex >= 0) {
            const nextPending = targetProject.tasks[nextIndex];
            targetProject.next = Array.isArray(nextPending) ? nextPending[0] : nextPending.title;
            nextTask = { index: nextIndex, title: targetProject.next };
          }
          writeProjects(projects);
        }
      }
    } catch (taskErr) {
      console.warn('Error auto-completing project task:', taskErr.message);
    }

    notifyMac('Orbit', `Changes for ${project.name} successfully merged into main.`);
    res.json({ ok: true, message: 'Changes successfully merged.', completedTask: completedTaskTitle, nextTask, projectId: project.id, projectName: project.name });
  } catch (err) {
    const conflict = err?.code === 'ORBIT_VERIFICATION_LIMIT'
      || err?.code === 'ORBIT_UNSAFE_GIT_CONFIG'
      || /unsupported filesystem entry|protected or unsupported merge path|merge driver|verification|verified|changed after|unsafe repository/i.test(String(err?.message || ''));
    res.status(conflict ? 409 : 500).json({
      error: err.message,
      ...(err?.violations ? {
        unsafeGitKeys: [...new Set(err.violations.map(item => item.key))],
        mergeDriverKeys: [...new Set(err.violations.filter(item => /^merge\..*\.driver$/.test(item.key)).map(item => item.key))]
      } : {})
    });
  }
});
app.post('/api/runs/:id/discard', exclusiveRunMutation, async (req, res) => {
  const run = getRun(req.params.id);
  if (!run) return res.status(404).json({ error: 'Run not found.' });
  if (run.status === 'merged') return res.status(409).json({ error: 'Merged runs cannot be discarded.' });
  if (run.status === 'discarded') return res.json({ ok: true, message: 'Changes were already discarded.' });
  if (run.terminationUncertain) return res.status(409).json({ error: 'Orbit has not proven that the previous process tree stopped. Use Stop to recover ownership before discarding.' });

  let entry = activeProcesses.get(run.id);
  if (!entry && unreleasedExecutionOwner(run)) {
    const persisted = persistedExecutionEntry(run);
    if (persisted.identityMismatch || (!persisted.entry && !persisted.safeWithoutChild)) {
      run.terminationUncertain = true;
      run.status = 'awaiting_review';
      run.gateStatus = 'needs_attention';
      run.error = 'Orbit cannot prove ownership of the previous process tree, so discard was blocked.';
      saveRun(run);
      return res.status(409).json({ error: run.error });
    }
    entry = persisted.entry;
  }
  if (run.status === 'running' || run.status === 'queued' || run.status === 'cancelling' || entry) {
    deactivateExecution(entry);
    run.executionGeneration = randomUUID();
    run.status = 'discarding';
    run.gateStatus = 'stopping';
    run.error = 'Orbit is stopping the complete process tree before discard.';
    saveRun(run);
    const termination = await terminateExecutionEntry(entry);
    if (!termination.terminated) {
      run.status = 'awaiting_review';
      run.gateStatus = 'needs_attention';
      run.error = 'Orbit could not confirm that the agent process stopped, so the worktree was not discarded.';
      run.terminationUncertain = true;
      saveRun(run);
      return res.status(409).json({ error: run.error });
    }
    if (run.executionOwner) {
      run.executionOwner.terminationConfirmedAt = new Date().toISOString();
      run.executionOwner.releasedAt = new Date().toISOString();
      run.executionOwner.pid = null;
      run.executionOwner.pgid = null;
    }
    run.terminationUncertain = false;
    saveRun(run);
    if (entry && activeProcesses.get(run.id) === entry) releaseExecution(run.id, entry);
  }
  if (rejectUnsafeExecutionLifecycle(res, run)) return;
  if (run.status !== 'discarding') {
    run.status = 'discarding';
    run.gateStatus = 'stopping';
    run.error = 'Orbit is removing the isolated worktree and branch.';
    saveRun(run);
  }
  const discard = finalizeDiscardArtifacts(run);
  if (!discard.ok) {
    run.gateStatus = 'needs_attention';
    run.error = discard.error;
    saveRun(run);
    return res.status(409).json({ error: discard.error, status: run.status });
  }
  run.status = 'discarded';
  run.gateStatus = 'cancelled';
  run.discardedAt = new Date().toISOString();
  saveRun(run);
  res.json({ ok: true, message: 'Changes discarded.' });
});
}
