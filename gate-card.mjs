export function createGateCard({ saveRun }) {
  function verificationExcludedPaths(run) {
    return [...new Set([...(run.orbitInstallDirs || []), ...(run.gateArtifacts || [])].map(path => String(path || '')).filter(Boolean))];
  }
  function completionGatePolicy(run) {
    return {
      build: run.gateChecks?.build || 'skipped',
      tests: run.gateChecks?.tests || 'skipped',
      visualQA: run.gateChecks?.visualQA || 'none',
      commands: (run.gateChecks?.checks || []).map(check => ({ directory: check.directory, kind: check.kind, command: check.command, status: check.status })),
      dependencyApprovalHash: run.dependencyApproval?.hash || null
    };
  }
  function recordPipelineGateOutcome(run, outcome) {
    if (!run.pipeline || outcome.state === 'repairing' || outcome.state === 'cancelled') return;
    const audit = run.pipelineStages?.find(stage => stage.id === 'audit');
    if (audit) {
      audit.status = outcome.state === 'awaiting_approval' ? 'paused' : outcome.state === 'failed' ? 'failed' : 'completed';
      audit.gateStatus = run.gateStatus;
      audit.gateMessage = run.gateMessage;
      if (audit.status === 'completed' || audit.status === 'failed') audit.finishedAt = new Date().toISOString();
    }
    if (outcome.state === 'ready' || outcome.state === 'failed') {
      run.result = `Pipeline completed: ${run.changedFiles?.length || 0} file${run.changedFiles?.length === 1 ? '' : 's'} changed; Completion Gate ${outcome.state === 'ready' ? 'verified the result' : 'requires attention'}.`;
      run.finishedAt = new Date().toISOString();
    }
    saveRun(run);
  }
  return { completionGatePolicy, recordPipelineGateOutcome, verificationExcludedPaths };
}
