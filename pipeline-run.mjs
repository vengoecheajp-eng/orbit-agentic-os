import { appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

// The three-step race: plan, then code on a copy, then the checks.
// The big server still owns the helpers. This file only runs the steps.
export function createPipelineRun(deps) {
  const {
    choosePlannerProvider, chooseCoderProvider, providerRunModel, skillInstructions,
    requestCodeCompletion, assertExecutionCurrent, ownedSpawnOptions, CODEX, CLAUDE,
    CLAUDE_MAX_BUDGET, CLAUDE_EFFORT, providerCliExecutionEnv, registerOwnedExecutionChild,
    unregisterOwnedExecutionChild, terminateExecutionEntry, executionIsCurrent,
    ExecutionCancelledError, generateWorkspaceCode, skillForRun, mountNativeSkill,
    nativeSkillDirective, saveOwnedRun, recordLiveSkillCleanup, commandExists,
    beginExecution, createWorktree, changedFiles, DEPENDENCY_RULE, RUNS_DIR, getRun,
    runCompletionGate, releaseExecution
  } = deps;

async function generateArchitecturePlan(project, prompt, plannerProvider, skill, plannerModel, run, entry) {
  const provider = plannerProvider || choosePlannerProvider();
  const model = plannerModel || providerRunModel(provider);
  const systemInstruction = 'Analyze the task and produce an architectural specification: scope, files to create or modify, implementation steps, and verification criteria. Plan only: do not modify files or execute mutation commands.';
  const userContent = `Project: ${project.name}\nSummary: ${project.summary || 'None'}\nRequest: ${prompt}${skillInstructions(skill)}`;
  if (!['codex', 'claude'].includes(provider)) {
    const signal = entry?.controller?.signal || AbortSignal.timeout(180000);
    const result = await requestCodeCompletion(provider, model, [{ role: 'system', content: systemInstruction }, { role: 'user', content: userContent }], entry ? AbortSignal.any([signal, AbortSignal.timeout(180000)]) : signal);
    if (entry) assertExecutionCurrent(run.id, entry);
    if (!result.text) throw new Error('Planner returned no specification. Retry or choose another model.');
    return result.text;
  }
  return new Promise((resolvePlan, rejectPlan) => {
    const instruction = `${systemInstruction}\n\n${userContent}`;
    const args = provider === 'codex'
      ? ['exec', '--model', model, '--json', '--sandbox', 'read-only', '--cd', project.repoPath, instruction]
      : ['-p', '--output-format', 'json', '--permission-mode', 'plan', '--model', model, '--max-budget-usd', CLAUDE_MAX_BUDGET, instruction];
    const child = spawn(provider === 'codex' ? CODEX : CLAUDE, args, ownedSpawnOptions({ cwd: project.repoPath, env: providerCliExecutionEnv(provider), stdio: ['ignore', 'pipe', 'pipe'] }));
    registerOwnedExecutionChild(run.id, entry, child);
    let output = '', failure = '', settled = false;
    const finish = async callback => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      const termination = await unregisterOwnedExecutionChild(run.id, entry, child);
      if (!termination.terminated) {
        rejectPlan(new Error('Planner exited, but Orbit could not confirm that every descendant process stopped.'));
        return false;
      }
      callback();
      return true;
    };
    const timer = setTimeout(() => {
      failure = 'Planner timed out. Retry or choose another model.';
      void terminateExecutionEntry({ child, children: new Set([child]), accepting: false, processGroup: process.platform !== 'win32' }, { graceMs: 0, forceMs: 600 });
    }, 180000);
    child.stdout.on('data', chunk => {
      if (entry && !executionIsCurrent(run.id, entry)) return;
      output += chunk;
      if (output.length > 1000000) {
        failure = 'Planner output exceeded the response limit.';
        void terminateExecutionEntry({ child, children: new Set([child]), accepting: false, processGroup: process.platform !== 'win32' }, { graceMs: 0, forceMs: 600 });
      }
    });
    child.stderr.on('data', () => {});
    child.on('error', error => { void finish(() => rejectPlan(error)); });
    child.on('close', code => {
      void finish(() => {
        if (entry && !executionIsCurrent(run.id, entry)) return rejectPlan(new ExecutionCancelledError());
        if (failure || code !== 0) return rejectPlan(new Error(failure || `${provider} planner failed (exit ${code}). Check model access or retry.`));
        try {
        let text;
        if (provider === 'claude') {
          const result = JSON.parse(output);
          if (result.is_error) throw new Error('Planner reported an error.');
          text = result.result;
        } else {
          text = output.split('\n').flatMap(line => {
            try { const event = JSON.parse(line); return event.type === 'item.completed' && event.item?.type === 'agent_message' ? [event.item.text] : []; }
            catch { return []; }
          }).join('\n');
        }
        if (!text) throw new Error('Selected planner returned no usable specification.');
        resolvePlan(text);
        } catch (error) { rejectPlan(error); }
      });
    });
  });
}

function executePipelineCodeStage(run, project, coderProvider, prompt, worktreePath, writeLog, entry) {
  if (!['codex', 'claude'].includes(coderProvider)) {
    const stageRun = { ...run, provider: coderProvider, model: run.coderModel || providerRunModel(coderProvider), prompt, worktreePath };
    return generateWorkspaceCode(stageRun, project, '', entry).then(() => {
      assertExecutionCurrent(run.id, entry);
      run.changedFiles = stageRun.changedFiles;
      run.codeAttempts = stageRun.codeAttempts;
      writeLog(`[Code] ${stageRun.result}\n`);
    });
  }
  return new Promise((resolve, reject) => {
    const coderModel = run.coderModel || providerRunModel(coderProvider);
    const executable = coderProvider === 'codex' ? CODEX : CLAUDE;

    if (!commandExists(executable)) {
      return reject(new Error(`${coderProvider} CLI executable is unavailable.`));
    }

    let skillRuntime = null;
    try {
      const skill = skillForRun(run);
      skillRuntime = mountNativeSkill({ skill, workspace: worktreePath, provider: coderProvider });
      if (skillRuntime) {
        run.skillRuntime = {
          mode: 'native_project_skill', provider: coderProvider, invocation: skillRuntime.invocation,
          path: skillRuntime.relativePath, identity: skillRuntime.identity, fileCount: skillRuntime.files.length, activatedAt: new Date().toISOString()
        };
        saveOwnedRun(run, entry);
        writeLog(`[Orbit] Activated approved skill ${skill.name} as ${skillRuntime.invocation} (${skillRuntime.files.length} package files).\n`);
      }
      const runtimePrompt = `${prompt}${nativeSkillDirective(skillRuntime)}`;
      const args = coderProvider === 'codex'
        ? ['exec', ...(coderModel ? ['--model', coderModel] : []), '--json', '--sandbox', 'workspace-write', '--cd', worktreePath, runtimePrompt]
        : ['-p', '--verbose', '--output-format', 'stream-json', '--permission-mode', 'acceptEdits', '--model', coderModel, '--effort', CLAUDE_EFFORT, '--max-budget-usd', CLAUDE_MAX_BUDGET, runtimePrompt];
      const child = spawn(executable, args, ownedSpawnOptions({ cwd: worktreePath, env: providerCliExecutionEnv(coderProvider), stdio: ['ignore', 'pipe', 'pipe'] }));
      registerOwnedExecutionChild(run.id, entry, child);
      let settled = false;
      const finish = async callback => {
        if (settled) return;
        settled = true;
        const termination = await unregisterOwnedExecutionChild(run.id, entry, child);
        recordLiveSkillCleanup(run, skillRuntime);
        if (!termination.terminated) {
          reject(new Error('Coder exited, but Orbit could not confirm that every descendant process stopped.'));
          return;
        }
        callback();
      };
      child.stdout.on('data', chunk => { if (executionIsCurrent(run.id, entry)) writeLog(chunk); });
      child.stderr.on('data', chunk => { if (executionIsCurrent(run.id, entry)) writeLog(chunk); });
      child.on('error', err => {
        void finish(() => {
          if (executionIsCurrent(run.id, entry)) writeLog(`[Coder error] ${err.message}\n`);
          reject(err);
        });
      });
      child.on('close', code => {
        void finish(() => {
          if (!executionIsCurrent(run.id, entry)) return reject(new ExecutionCancelledError());
          if (code === 0) resolve();
          else reject(new Error(`Coder exited with status ${code}. Inspect its output and retry.`));
        });
      });
    } catch (err) {
      recordLiveSkillCleanup(run, skillRuntime);
      writeLog(`[Coder spawn error] ${err.message}\n`);
      reject(err);
    }
  });
}

async function launchPipelineRun(run, project) {
  const controller = new AbortController();
  const entry = beginExecution(run, { controller, kind: 'pipeline' });
  run.status = 'running';
  run.startedAt = new Date().toISOString();
  run.pipeline = true;
  run.pipelineStages = [
    { id: 'plan', name: 'Architect & Planner', provider: run.plannerProvider || 'auto', status: 'running', startedAt: new Date().toISOString() },
    { id: 'code', name: 'Code Builder', provider: run.coderProvider || 'auto', status: 'pending' },
    { id: 'audit', name: 'Gatekeeper & Audit', provider: 'completion_gate', status: 'pending' }
  ];
  run.currentStage = 'plan';
  saveOwnedRun(run, entry);

  const logFile = join(RUNS_DIR, `${run.id}.log`);
  const writeLog = chunk => { if (executionIsCurrent(run.id, entry)) appendFileSync(logFile, chunk); };

  try {
    writeLog(`[Orbit Pipeline] Collaborative multi-agent run ${run.id} started.\n`);
    writeLog(`[Stage 1/3: Architect & Planner] Generating technical specification...\n`);

    const plan = await generateArchitecturePlan(project, run.prompt, run.plannerProvider, skillForRun(run), run.plannerModel, run, entry);
    assertExecutionCurrent(run.id, entry);
    run.pipelineStages[0].status = 'completed';
    run.pipelineStages[0].finishedAt = new Date().toISOString();
    run.pipelineStages[0].result = plan;
    run.pipelinePlan = plan;
    writeLog(`\n[Stage 1 Completed] Architectural Plan established.\n\n`);
    saveOwnedRun(run, entry);

    writeLog(`[Stage 2/3: Code Builder] Creating isolated Git worktree...\n`);
    run.currentStage = 'code';
    run.pipelineStages[1].status = 'running';
    run.pipelineStages[1].startedAt = new Date().toISOString();
    saveOwnedRun(run, entry);

    let worktreePath;
    if (run.worktreePath) worktreePath = run.worktreePath;
    else worktreePath = createWorktree(project, run);
    saveOwnedRun(run, entry);

    const enrichedPrompt = `Project: ${project.name}\nObjective: ${run.prompt}\n\n=== ARCHITECTURAL SPEC (STAGE 1 PLAN) ===\n${plan}\n\n=== IMPLEMENTATION INSTRUCTIONS ===\nImplement the changes according to the architectural plan in this worktree. Run any relevant tests, ensure clean syntax, and output a summary of files modified.\n${DEPENDENCY_RULE}`;

    const coderProvider = run.coderProvider || chooseCoderProvider();
    run.pipelineStages[1].provider = coderProvider;
    run.provider = coderProvider;
    run.model = run.coderModel || providerRunModel(coderProvider);
    run.executionMode = 'code';
    run.localMode = 'write';
    saveOwnedRun(run, entry);

    await executePipelineCodeStage(run, project, coderProvider, enrichedPrompt, worktreePath, writeLog, entry);
    assertExecutionCurrent(run.id, entry);

    run.pipelineStages[1].status = 'completed';
    run.pipelineStages[1].finishedAt = new Date().toISOString();
    run.changedFiles = changedFiles(run.worktreePath);
    run.pipelineStages[1].changedFiles = run.changedFiles;
    writeLog(`\n[Stage 2 Completed] Code implementation done. Changed files: ${run.changedFiles.length}\n\n`);
    saveOwnedRun(run, entry);

    writeLog(`[Stage 3/3: Gatekeeper & Audit] Running Completion Gate...\n`);
    run.currentStage = 'audit';
    run.pipelineStages[2].status = 'running';
    run.pipelineStages[2].startedAt = new Date().toISOString();
    saveOwnedRun(run, entry);

    releaseExecution(run.id, entry);
    const current = getRun(run.id);
    if (!current || current.status === 'cancelled' || current.executionGeneration !== entry.generation) return;
    const outcome = await runCompletionGate(current, project);
    if (outcome.state === 'ready' || outcome.state === 'failed') appendFileSync(logFile, `\n[Orbit Pipeline Finished] Gate outcome: ${outcome.state}.\n`);
  } catch (error) {
    if (error.name === 'AbortError' || !executionIsCurrent(run.id, entry)) return;
    run.status = 'failed';
    run.error = error.message;
    run.finishedAt = new Date().toISOString();
    writeLog(`\n[Pipeline Error] ${error.message}\n`);
    saveOwnedRun(run, entry);
  } finally {
    releaseExecution(run.id, entry);
  }
}

  return { generateArchitecturePlan, executePipelineCodeStage, launchPipelineRun };
}
