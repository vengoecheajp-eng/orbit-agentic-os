// Extracted from server.mjs. Shared server state is passed in explicitly.
import { existsSync, readFileSync, renameSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { runVisualQA } from './visual-qa.mjs';
import { modelAdvice } from './model-policy.mjs';
import { plainRoute } from './run-ledger.mjs';
import { mountNativeSkill, nativeSkillDirective } from './skill-runtime.mjs';
import { WORKFLOW_LIBRARY } from './project-intelligence.mjs';
import { ownedSpawnOptions, terminateExecutionEntry } from './execution-ownership.mjs';
import { createPipelineRun } from './pipeline-run.mjs';
import { createVerificationFingerprint, verificationMatches } from './verification-fingerprint.mjs';
import { readProjectSourceGraph } from './project-desk.mjs';
import { normalizeClaimPaths } from './task-graph.mjs';
import { sourceImpact } from './source-graph.mjs';
import { attachPreviewDependencies, detachPreviewDependencies, findPreviewDirectory, previewCommand } from './preview-room.mjs';
import { DEPENDENCY_RULE } from './prompt-card.mjs';
import { createDeskClaims } from './desk-claims.mjs';
import { commandExists, isGitRepo } from './tool-check.mjs';
import { createHelperPick } from './helper-pick.mjs';
import { runBaseCommit } from './fingerprint.mjs';

export function registerRunStartRoutes({ CLAUDE, CLAUDE_EFFORT, CLAUDE_MAX_BUDGET, CODEX, EVIDENCE_DIR, ExecutionCancelledError, RUNS_DIR, activeProcesses, app, approvedSkill, assertExecutionCurrent, attachPreviewProcessObservers, authorizePreviewDependencies, availablePreviewPort, beginExecution, changedFiles, chooseProvider, claudeSession, codexSession, createWorktree, executionIsCurrent, generateWorkspaceCode, getRun, isCloudPlanProvider, launchProviderRun, localModels, providerCliExecutionEnv, providerRunModel, providers, readProjects, readProviderSettings, recordLiveSkillCleanup, registerOwnedExecutionChild, releaseExecution, requestCodeCompletion, requestedRunModel, restrictedExecutionEnv, runCompletionGate, saveOwnedRun, saveRun, skillForRun, skillInstructions, stopPreviewProcess, unregisterOwnedExecutionChild, waitForPreview }) {
app.get('/api/runs/:id/evidence/:mode', (req, res) => {
  const { id, mode } = req.params;
  if (!['desktop', 'mobile'].includes(mode)) return res.status(400).json({ error: 'Mode must be desktop or mobile.' });
  const file = join(EVIDENCE_DIR, `${id}-${mode}.png`);
  if (!existsSync(file)) return res.status(404).json({ error: 'Screenshot not found.' });
  res.sendFile(file);
});
function onDemandVisualQaFingerprint(run, project) {
  return createVerificationFingerprint({
    directory: run.worktreePath,
    baseCommit: runBaseCommit(run, project),
    excludedPaths: [...new Set((run.orbitInstallDirs || []).map(path => String(path || '')).filter(Boolean))],
    policy: { purpose: 'on-demand-visual-qa-content', version: 1 }
  });
}
function discardVisualQaEvidence(runId) {
  for (const mode of ['desktop', 'mobile']) {
    try { unlinkSync(join(EVIDENCE_DIR, `${runId}-${mode}.png`)); }
    catch { /* The browser may have failed before writing this viewport. */ }
  }
}
function promoteVisualQaEvidence(attemptId, runId) {
  const pairs = ['desktop', 'mobile'].map(mode => ({
    source: join(EVIDENCE_DIR, `${attemptId}-${mode}.png`),
    target: join(EVIDENCE_DIR, `${runId}-${mode}.png`)
  }));
  if (!pairs.every(({ source }) => existsSync(source))) throw new Error('Visual QA did not produce both required viewport screenshots.');
  for (const { source, target } of pairs) renameSync(source, target);
}
app.post('/api/runs/:id/visual-qa', async (req, res) => {
  const run = getRun(req.params.id);
  if (!run) return res.status(404).json({ error: 'Run not found.' });
  if (run.status !== 'awaiting_review' || activeProcesses.has(run.id)) {
    return res.status(409).json({ error: 'Visual QA is available only after the agent and Completion Gate have stopped writing to the worktree.' });
  }
  if (!run.worktreePath || !existsSync(run.worktreePath)) {
    return res.status(400).json({ error: 'Run does not have an active worktree to inspect.' });
  }
  const project = readProjects().find(p => p.id === run.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found.' });

  const previewDir = findPreviewDirectory(run.worktreePath);
  if (!previewDir) return res.status(422).json({ error: 'No runnable web application (with a dev script) found in this worktree.' });
  const expectedGeneration = run.executionGeneration || null;

  let tempPreview = null;
  let sourceFingerprint = null;
  const evidenceAttemptId = `${run.id}-visual-${randomUUID()}`;
  try {
    const authorization = await authorizePreviewDependencies({ path: previewDir, runId: run.id }, project);
    if (!authorization.ok) return res.status(authorization.status).json(authorization);
    // Generation alone does not prove immutability: a user, tool, or lingering
    // process can change the worktree without touching the run JSON. Capture
    // authoritative source evidence before any preview process starts.
    sourceFingerprint = onDemandVisualQaFingerprint(authorization.run || run, project);
    const port = await availablePreviewPort();
    const command = previewCommand(previewDir, port);
    const dependencyLinks = attachPreviewDependencies(previewDir, project.repoPath);
    const child = spawn(command.command, command.args, ownedSpawnOptions({
      cwd: previewDir,
      env: restrictedExecutionEnv({ PORT: String(port) }),
      stdio: ['ignore', 'pipe', 'pipe']
    }));
    tempPreview = {
      process: child,
      url: `http://127.0.0.1:${port}`,
      source: 'on_demand_visual_qa',
      runId: run.id,
      startedAt: new Date().toISOString(),
      log: '',
      dependencyLinks
    };
    attachPreviewProcessObservers(tempPreview);

    await waitForPreview(tempPreview, 15000);
    const report = await runVisualQA({
      previewUrl: tempPreview.url,
      runId: evidenceAttemptId,
      evidenceDir: EVIDENCE_DIR
    });

    // A development server is project-controlled code and can write files.
    // Stop its entire process group and remove Orbit's dependency link before
    // comparing the final source evidence or persisting the report.
    const termination = await stopPreviewProcess(tempPreview);
    if (!termination.terminated) {
      const error = new Error('Orbit could not prove that the temporary preview process tree stopped. Visual evidence was discarded.');
      error.code = 'ORBIT_PREVIEW_TERMINATION_UNCERTAIN';
      throw error;
    }
    detachPreviewDependencies(tempPreview.dependencyLinks);
    tempPreview.dependencyLinks = [];

    const latestRun = getRun(run.id);
    if (!latestRun || latestRun.status === 'cancelled' || (latestRun.executionGeneration || null) !== expectedGeneration) {
      discardVisualQaEvidence(evidenceAttemptId);
      return res.status(409).json({ error: 'This run changed while visual QA was in progress. The stale report was discarded.' });
    }
    const finalFingerprint = onDemandVisualQaFingerprint(latestRun, project);
    if (!verificationMatches(sourceFingerprint, finalFingerprint)) {
      discardVisualQaEvidence(evidenceAttemptId);
      return res.status(409).json({ error: 'Project files changed while visual QA was in progress. The stale report and screenshots were discarded.' });
    }

    if (report.hasScreenshots) {
      promoteVisualQaEvidence(evidenceAttemptId, run.id);
      report.desktopScreenshot = `/api/runs/${run.id}/evidence/desktop`;
      report.mobileScreenshot = `/api/runs/${run.id}/evidence/mobile`;
    }
    latestRun.visualQA = report;
    if (report.hasScreenshots) {
      latestRun.desktopScreenshot = `/api/runs/${run.id}/evidence/desktop`;
      latestRun.mobileScreenshot = `/api/runs/${run.id}/evidence/mobile`;
    }
    if (!latestRun.gateChecks) latestRun.gateChecks = {};
    latestRun.gateChecks.visualQA = report.status;
    saveRun(latestRun);

    res.json({ ok: true, report, run: latestRun });
  } catch (error) {
    discardVisualQaEvidence(evidenceAttemptId);
    const status = error.code === 'ORBIT_PREVIEW_PROCESS_START_FAILED' ? 422 : error.code === 'ORBIT_PREVIEW_TERMINATION_UNCERTAIN' ? 409 : 500;
    res.status(status).json({ error: error.message });
  } finally {
    if (tempPreview?.process && tempPreview.process.exitCode === null) {
      await terminateExecutionEntry({
        child: tempPreview.process,
        children: new Set([tempPreview.process]),
        accepting: false,
        processGroup: process.platform !== 'win32'
      });
    }
    detachPreviewDependencies(tempPreview?.dependencyLinks);
  }
});
const { detectActiveRunCollisions, getActiveRunsForProject, getRunActiveFiles, reserveRunClaim, runsHoldingClaims } = createDeskClaims({ runsDirectory: RUNS_DIR });
app.post('/api/runs/check-collision', (req, res) => {
  const { projectId } = req.body;
  if (!projectId) return res.status(400).json({ error: 'Missing projectId.' });
  const collision = detectActiveRunCollisions(projectId);
  if (collision) return res.json(collision);
  return res.json({ collisionDetected: false, activeRuns: [] });
});
app.post('/api/runs/parallel', (req, res) => {
  const { projectId, prompt, providers: requested, models: requestedModels = {}, skillId, allowConcurrent, workflowId, evaluationLabel } = req.body;
  if (!projectId || !String(prompt || '').trim()) return res.status(400).json({ error: 'Select a project and provide a prompt.' });
  const selections = req.body.selections || (Array.isArray(requested) ? requested.map(provider => ({ provider, model: requestedModels[provider] })) : []);
  if (!Array.isArray(selections) || selections.length < 2 || selections.length > 3 || selections.some(item => !item || typeof item.provider !== 'string')) return res.status(400).json({ error: 'Select between 2 and 3 model slots.' });
  const project = readProjects().find(item => item.id === projectId);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const executionMode = req.body.executionMode === 'plan' ? 'plan' : 'code';
  if (executionMode === 'code' && !isGitRepo(project.repoPath)) return res.status(422).json({ error: 'Connect a local Git project to compare coding runs.' });
  const skill = skillId ? approvedSkill(skillId) : null;
  if (skillId && !skill) return res.status(422).json({ error: 'Selected skill does not exist or is not approved.' });
  const workflow = workflowId ? WORKFLOW_LIBRARY.find(item => item.id === workflowId) : null;
  if (workflowId && !workflow) return res.status(422).json({ error: 'Selected workflow does not exist.' });

  if (!allowConcurrent) {
    const collision = detectActiveRunCollisions(projectId);
    if (collision) return res.status(409).json(collision);
  }
  const activeRuns = getActiveRunsForProject(projectId);

  const available = providers(); const groupId = randomUUID(); const created = [];
  for (const selection of selections) {
    const provider = selection.provider;
    if (!available.find(item => item.id === provider)?.available) return res.status(422).json({ error: `Connect ${provider} before comparing.` });
    if (!['local', 'gemini', 'deepseek'].includes(provider) && !isCloudPlanProvider(provider) && !isGitRepo(project.repoPath)) return res.status(422).json({ error: 'Connect a local Git repository for CLI runs.' });
    const localMode = executionMode === 'code' ? 'write' : 'plan';
    let model;
    try { model = requestedRunModel(provider, selection.model); }
    catch (error) { return res.status(422).json({ error: error.message }); }
    const run = { id: randomUUID(), groupId, parallel: true, evaluation: req.body.evaluation === true, evaluationLabel: String(evaluationLabel || workflow?.name || 'Model evaluation').slice(0, 120), workflowId: workflow?.id, projectId, projectName: project.name, provider, routeReason: req.body.evaluation === true ? 'Evaluation Lab model comparison' : 'Parallel model comparison', model, effort: provider === 'claude' ? CLAUDE_EFFORT : null, localMode, prompt: String(prompt).trim(), skillId: skill?.id, skillName: skill?.name, skillHash: skill?.contentHash, status: 'queued', createdAt: new Date().toISOString() };
    if (allowConcurrent && activeRuns.length) {
      run.concurrent = true;
      run.concurrentWith = activeRuns.map(r => r.id);
    }
    run.executionMode = executionMode;
    run.modelAdvice = modelAdvice(run.prompt, provider, model, available);
    created.push(run);
  }
  if (created.length < 2) return res.status(422).json({ error: 'Not enough available providers to compare.' });
  const peers = created.map(run => run.id); for (const run of created) { run.parallelPeers = peers.filter(id => id !== run.id); saveRun(run); }
  res.status(202).json({ groupId, runs: created });
  for (const run of created) launchProviderRun(run, project);
});
app.get('/api/runs/group/:groupId', (req, res) => {
  const runs = readdirSync(RUNS_DIR).filter(file => file.endsWith('.json')).map(file => JSON.parse(readFileSync(join(RUNS_DIR, file), 'utf8'))).filter(run => run.groupId === req.params.groupId).sort((a,b) => a.createdAt.localeCompare(b.createdAt));
  if (!runs.length) return res.status(404).json({ error: 'Group not found.' });
  res.json({ groupId: req.params.groupId, done: runs.every(run => !['queued', 'running'].includes(run.status)), runs });
});
const { chooseCoderProvider, choosePlannerProvider } = createHelperPick({ claudeSession, codexSession, localModels, readProviderSettings });
const { generateArchitecturePlan, executePipelineCodeStage, launchPipelineRun } = createPipelineRun({
  choosePlannerProvider, chooseCoderProvider, providerRunModel, skillInstructions,
  requestCodeCompletion, assertExecutionCurrent, ownedSpawnOptions, CODEX, CLAUDE,
  CLAUDE_MAX_BUDGET, CLAUDE_EFFORT, providerCliExecutionEnv, registerOwnedExecutionChild,
  unregisterOwnedExecutionChild, terminateExecutionEntry, executionIsCurrent,
  ExecutionCancelledError, generateWorkspaceCode, skillForRun, mountNativeSkill,
  nativeSkillDirective, saveOwnedRun, recordLiveSkillCleanup, commandExists,
  beginExecution, createWorktree, changedFiles, DEPENDENCY_RULE, RUNS_DIR, getRun,
  runCompletionGate, releaseExecution
});
app.post('/api/runs/pipeline', async (req, res) => {
  const { projectId, prompt, plannerProvider: requestedPlanner, coderProvider: requestedCoder, plannerModel: requestedPlannerModel, coderModel: requestedCoderModel, skillId, allowConcurrent } = req.body;
  if (!projectId || !String(prompt || '').trim()) return res.status(400).json({ error: 'Select a project and provide a prompt.' });
  const project = readProjects().find(item => item.id === projectId);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  if (!isGitRepo(project.repoPath)) return res.status(422).json({ error: 'Connect a local Git repository before starting an agent pipeline.' });
  const skill = skillId ? approvedSkill(skillId) : null;
  if (skillId && !skill) return res.status(422).json({ error: 'Selected skill does not exist or is not approved.' });

  if (!allowConcurrent) {
    const collision = detectActiveRunCollisions(projectId);
    if (collision) return res.status(409).json(collision);
  }
  const activeRuns = getActiveRunsForProject(projectId);

  const plannerProvider = requestedPlanner || choosePlannerProvider();
  const coderProvider = requestedCoder || chooseCoderProvider();
  const connected = providers().filter(item => item.available).map(item => item.id);
  if (!connected.includes(plannerProvider) || !connected.includes(coderProvider)) return res.status(422).json({ error: 'Connect the selected planner and coder before starting.' });
  let plannerModel, coderModel;
  try {
    plannerModel = requestedRunModel(plannerProvider, requestedPlannerModel);
    coderModel = requestedRunModel(coderProvider, requestedCoderModel);
  } catch (error) { return res.status(422).json({ error: error.message }); }

  const taskIndex = typeof req.body.taskIndex === 'number' ? req.body.taskIndex : undefined;
  const taskTitle = req.body.taskTitle ? String(req.body.taskTitle).trim() : undefined;

  const run = {
    id: randomUUID(),
    projectId,
    projectName: project.name,
    pipeline: true,
    provider: 'pipeline',
    plannerProvider,
    coderProvider,
    plannerModel,
    coderModel,
    routeReason: `Pipeline Relay: ${plannerProvider} (Plan) → ${coderProvider} (Code) → Completion Gate (Audit)`,
    model: `Pipeline (${plannerModel} + ${coderModel})`,
    prompt: String(prompt).trim(),
    taskIndex,
    taskTitle,
    skillId: skill?.id,
    skillName: skill?.name,
    skillHash: skill?.contentHash,
    status: 'queued',
    createdAt: new Date().toISOString()
  };
  if (allowConcurrent && activeRuns.length) {
    run.concurrent = true;
    run.concurrentWith = activeRuns.map(r => r.id);
  }

  saveRun(run);
  res.status(202).json(run);
  launchPipelineRun(run, project);
});
app.post('/api/runs', async (req, res) => {
  const { projectId, prompt, provider: requestedProvider = 'auto', model: requestedModel, localWrite, executionMode: requestedExecutionMode, intent, skillId, allowConcurrent, taskIndex: reqTaskIndex, taskTitle: reqTaskTitle } = req.body;
  if (requestedExecutionMode && !['code', 'plan'].includes(requestedExecutionMode)) return res.status(400).json({ error: 'Choose code or plan mode.' });
  if (!projectId || !String(prompt || '').trim()) return res.status(400).json({ error: 'Select a project and provide a prompt.' });
  const project = readProjects().find(item => item.id === projectId);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const skill = skillId ? approvedSkill(skillId) : null;
  if (skillId && !skill) return res.status(422).json({ error: 'Selected skill does not exist or is not approved.' });
  const route = chooseProvider(prompt, requestedProvider);
  const provider = route.provider;
  let model;
  try { model = requestedRunModel(provider, requestedModel); }
  catch (error) { return res.status(422).json({ error: error.message }); }

  if (!allowConcurrent) {
    const collision = detectActiveRunCollisions(projectId);
    if (collision) return res.status(409).json(collision);
  }
  const activeRuns = getActiveRunsForProject(projectId);

  if (!providers().find(item => item.id === provider)?.available) return res.status(422).json({ error: `${provider} is not configured yet.` });
  if (!['gemini', 'deepseek', 'local'].includes(provider) && !isCloudPlanProvider(provider) && !isGitRepo(project.repoPath)) return res.status(422).json({ error: 'Connect a local folder that is a Git repository first.' });
  const executionMode = requestedExecutionMode || (provider === 'local' && localWrite === false ? 'plan' : 'code');
  if (executionMode === 'code' && !isGitRepo(project.repoPath)) return res.status(422).json({ error: 'Connect or create a local Git project before starting a coding run.' });
  const localMode = executionMode === 'code' ? 'write' : 'plan';
  const extendedLocalWrite = executionMode === 'code';
  const taskIndex = typeof reqTaskIndex === 'number' ? reqTaskIndex : undefined;
  const taskTitle = reqTaskTitle ? String(reqTaskTitle).trim() : undefined;
  const run = { id: randomUUID(), projectId, projectName: project.name, provider, routeReason: route.reason, model, effort: provider === 'claude' ? CLAUDE_EFFORT : null, localMode, localCodingMode: provider === 'local' ? (extendedLocalWrite ? 'extended' : 'strict') : null, prompt: String(prompt).trim(), taskIndex, taskTitle, skillId: skill?.id, skillName: skill?.name, skillHash: skill?.contentHash, status: 'queued', createdAt: new Date().toISOString() };
  if (allowConcurrent && activeRuns.length) {
    run.concurrent = true;
    run.concurrentWith = activeRuns.map(r => r.id);
  }
  run.executionMode = executionMode;
  run.modelAdvice = modelAdvice(run.prompt, provider, model, providers());
  run.routeNote = plainRoute(run);
  try { reserveRunClaim(run, project, req.body.paths); }
  catch (error) { return res.status(error.status || 400).json({ error: error.message, waitingOn: error.waitingOn, conflict: error.conflict }); }
  if (run.executionMode === 'code' && Array.isArray(req.body.paths) && isGitRepo(project.repoPath)) {
    try { run.sourceImpact = sourceImpact(readProjectSourceGraph(project.repoPath), normalizeClaimPaths(req.body.paths)); }
    catch { /* a missing map does not block the run */ }
  }
  saveRun(run); res.status(202).json(run);
  if (provider === 'local' && localMode === 'write' && !isGitRepo(project.repoPath)) { run.status = 'needs_model'; run.result = 'Connect the local repository before asking Ollama to make changes.'; saveRun(run); } else launchProviderRun(run, project);
});

return { reserveRunClaim };
}
