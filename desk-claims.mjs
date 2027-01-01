import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { claimConflict, claimHolders, normalizeClaimPaths, taskReadiness } from './task-graph.mjs';

export function createDeskClaims({ runsDirectory }) {
  const RUNS_DIR = runsDirectory;
  function runsHoldingClaims(projectId) {
    return readdirSync(RUNS_DIR).filter(file => file.endsWith('.json')).flatMap(file => {
      try {
        const stored = JSON.parse(readFileSync(join(RUNS_DIR, file), 'utf8'));
        return stored?.projectId === projectId ? [stored] : [];
      } catch { return []; }
    });
  }
  function reserveRunClaim(run, project, requestedPaths = run.claim?.paths) {
    if (run.executionMode !== 'code' || run.parallel) return null;
    const taskKey = Number.isInteger(run.taskIndex) ? `task:${run.taskIndex}` : '';
    if (taskKey) {
      const readiness = taskReadiness(project.tasks || [], run.taskIndex);
      if (!readiness.ok) throw Object.assign(new Error(readiness.error), { status: 409, waitingOn: readiness.waitingOn });
    }
    const paths = normalizeClaimPaths(requestedPaths || []);
    if (!taskKey && !paths.length) return null;
    const conflict = claimConflict(claimHolders(runsHoldingClaims(run.projectId)), {
      runId: run.id, paths, taskKey, peers: run.parallelPeers || []
    });
    if (conflict) {
      throw Object.assign(new Error(conflict.paths.length ? 'Another run already claimed one of these files.' : 'That task is already claimed by another run.'), { status: 409, conflict });
    }
    run.claim = { paths, taskKey, claimedAt: run.claim?.claimedAt || new Date().toISOString() };
    return run.claim;
  }
  function getActiveRunsForProject(projectId) {
    return readdirSync(RUNS_DIR)
      .filter(file => file.endsWith('.json'))
      .map(file => {
        try { return JSON.parse(readFileSync(join(RUNS_DIR, file), 'utf8')); } catch { return null; }
      })
      .filter(Boolean)
      .filter(item => item.projectId === projectId && ['running', 'queued'].includes(item.status));
  }

  function getRunActiveFiles(run) {
    if (Array.isArray(run?.changedFiles) && run.changedFiles.length) {
      return run.changedFiles.map(f => (typeof f === 'string' ? f : f.file || f.path)).filter(Boolean);
    }
    if (run?.worktreePath && existsSync(run.worktreePath)) {
      try {
        const status = spawnSync('git', ['-C', run.worktreePath, 'status', '--porcelain'], { encoding: 'utf8' });
        if (status.status === 0 && status.stdout.trim()) {
          return status.stdout.split('\n').filter(Boolean).map(l => l.slice(3).trim());
        }
      } catch {}
    }
    return [];
  }

  function detectActiveRunCollisions(projectId) {
    const activeRuns = getActiveRunsForProject(projectId);
    if (!activeRuns.length) return null;
    return {
      error: `An execution is already active for this project (${activeRuns[0].id}).`,
      collisionDetected: true,
      requiresConfirmation: true,
      activeRuns: activeRuns.map(r => ({
        id: r.id,
        provider: r.provider,
        model: r.model,
        prompt: r.prompt ? (r.prompt.slice(0, 140) + (r.prompt.length > 140 ? '…' : '')) : '',
        startedAt: r.startedAt || r.createdAt,
        status: r.status,
        branch: r.branch,
        modifiedFiles: getRunActiveFiles(r)
      }))
    };
  }

  return { detectActiveRunCollisions, getActiveRunsForProject, getRunActiveFiles, reserveRunClaim, runsHoldingClaims };
}
