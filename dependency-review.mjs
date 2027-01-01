// Extracted from server.mjs. Shared server state is passed in explicitly.
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, lstatSync, chmodSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { customIndexEcosystems, declaresDependencies, dependencySnapshotsOnlyLockfilesChanged, expectedInstallLockfiles, hasDependencyChanges, installStepSignature, lockInstallStepsToReviewedSources, projectSetupRule, publicNpmRegistry, registryDisplay, rememberSetup, rememberedSetup, setupLockNames, setupMemoryKey, summarizeInstallError } from './dependency-gate.mjs';
import { ECOSYSTEMS, classifyPath, detectProjects, diffParsed, pyprojectDependencies, rawDiff, registryLookup, stepLabel } from './ecosystems.mjs';
import { detachPreviewDependencies, pathEntryExists } from './preview-room.mjs';
import { DEPENDENCY_TOTAL_MAX_BYTES, changedPaths, projectDirectoryFor } from './dependency-reader.mjs';
import { commandExists } from './tool-check.mjs';
import { createDependencyScan } from './dependency-scan.mjs';
import { readManifestText, runBaseCommit, sha256 } from './fingerprint.mjs';

export function createDependencyReview({ DATA, EXECUTION_HOME, ExecutionCancelledError, INSTALL_TIMEOUT, RUNS_DIR, activeProcesses, assertDependencyTreeSafe, assertExecutionCurrent, changedFiles, dependencyFileRecord, dependencyInstalls, getRun, gitDependencyBlob, notifyMac, notifyTelegramDependencyRequest, registerOwnedExecutionChild, registryLookups, restrictedExecutionEnv, runCommand, saveOwnedRun, saveRun, unregisterOwnedExecutionChild }) {
// Every dependency declaration, lockfile, and registry setting the run added,
// changed, or deleted, compared with the commit the run started from. A
// deletion is security-relevant too: removing a lockfile or registry policy
// must never bypass the approval gate.
function collectDependencyChanges(run, project) {
  const base = runBaseCommit(run, project);
  if (!base) return [];
  // Git does not report FIFOs and some other special untracked entries. Inspect
  // the tree first so project detection can never block while reading one.
  assertDependencyTreeSafe(run.worktreePath);
  const items = [];
  let inspectedBytes = 0;
  for (const path of changedPaths(run.worktreePath, base)) {
    const info = classifyPath(path);
    if (!info) continue;
    const fullPath = join(run.worktreePath, path);
    const baseRecord = gitDependencyBlob(run.worktreePath, base, path, info);
    const baseText = baseRecord?.bytes.toString('utf8') ?? null;
    let nextExists = true;
    try { lstatSync(fullPath); }
    catch (error) {
      if (error?.code === 'ENOENT') nextExists = false;
      else throw new Error(`Orbit could not inspect dependency path ${path}: ${error.message}`);
    }
    if (!nextExists) {
      if (baseText === null) continue;
      inspectedBytes += baseRecord.bytes.length;
      if (inspectedBytes > DEPENDENCY_TOTAL_MAX_BYTES) throw new Error('Dependency review exceeds the safe size limit.');
      const directory = relative(run.worktreePath, projectDirectoryFor(run.worktreePath, path, info.ecosystem)) || '.';
      items.push({
        path,
        ecosystem: info.ecosystem,
        kind: 'deleted',
        directory,
        identity: { ...baseRecord.snapshot, type: 'deleted', previousType: baseRecord.snapshot.type, previousMode: baseRecord.snapshot.mode },
        added: [],
        changed: [],
        scripts: [],
        raw: { sha: sha256(`deleted:${sha256(baseText)}`), isNew: false, isDeleted: true, added: 0, removed: baseText.split(/\r?\n/).length }
      });
      continue;
    }
    const nextRecord = dependencyFileRecord(run.worktreePath, path, info);
    inspectedBytes += nextRecord.bytes.length + (baseRecord?.bytes.length || 0);
    if (inspectedBytes > DEPENDENCY_TOTAL_MAX_BYTES) throw new Error('Dependency review exceeds the safe size limit.');
    const nextText = nextRecord.bytes.toString('utf8');
    if (baseText === nextText && baseRecord?.snapshot.mode === nextRecord.snapshot.mode && baseRecord?.snapshot.type === nextRecord.snapshot.type) continue;
    const directory = relative(run.worktreePath, projectDirectoryFor(run.worktreePath, path, info.ecosystem)) || '.';
    const item = { path, ecosystem: info.ecosystem, kind: info.kind, directory, identity: nextRecord.snapshot, added: [], changed: [], scripts: [] };
    if (info.kind === 'manifest') {
      let next = null;
      let previous = null;
      try { next = info.parse(nextText); } catch { /* Shown as a text change below. */ }
      try { previous = baseText === null ? null : info.parse(baseText); } catch { previous = null; }
      if (next) {
        const diff = diffParsed(previous, next);
        if (hasDependencyChanges(diff)) {
          items.push(Object.assign(item, diff));
          continue;
        }
        // packageManager/tool configuration and other dependency semantics can
        // change without adding a package. Review every changed dependency
        // manifest rather than silently dropping those bytes from the gate.
        item.kind = 'raw';
        item.raw = { ...rawDiff(baseText, nextText), sha: sha256(nextRecord.bytes), isNew: baseText === null };
        items.push(item);
        continue;
      }
      item.kind = 'raw';
    }
    item.raw = { ...rawDiff(baseText, nextText), sha: sha256(nextRecord.bytes), isNew: baseText === null };
    items.push(item);
  }
  return items.sort((a, b) => a.path.localeCompare(b.path));
}
// npm registry for a package. Orbit reads project policy only; it never reads
// a user's global credential-bearing .npmrc into an autonomous run.
function npmRegistryFor(name, directories) {
  if (process.env.ORBIT_NPM_REGISTRY) return process.env.ORBIT_NPM_REGISTRY;
  const values = {};
  for (const directory of [...directories].filter(Boolean).reverse()) {
    const file = join(directory, '.npmrc');
    if (!existsSync(file)) continue;
    const record = dependencyFileRecord(directory, '.npmrc', { ecosystem: 'npm', kind: 'config' });
    for (const line of record.bytes.toString('utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([^#;=\s][^=]*?)\s*=\s*(.+?)\s*$/);
      if (match) values[match[1]] = match[2];
    }
  }
  const scope = name.startsWith('@') ? name.split('/')[0] : null;
  return (scope && values[`${scope}:registry`]) || values.registry || 'https://registry.npmjs.org';
}
async function fetchRegistryInfo(lookup, signal = null) {
  // Air-gapped installs (and the test suite) can turn lookups off.
  if (process.env.ORBIT_REGISTRY_LOOKUPS === 'off') return { found: null, error: 'Registry lookups are turned off on this computer.' };
  const cacheId = `${lookup.id}:${sha256(lookup.url)}`;
  const cached = registryLookups.get(cacheId);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.value;
  let value;
  try {
    const timeoutSignal = AbortSignal.timeout(6000);
    const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    const response = await fetch(lookup.url, { headers: { Accept: lookup.text ? 'application/xml, text/xml' : 'application/json', 'User-Agent': 'orbit-agentic-os (local dependency review)' }, signal: requestSignal });
    if (response.status === 404 || response.status === 410) value = { found: false };
    else if (response.status === 401 || response.status === 403) value = { found: null, error: 'The registry requires sign-in, so this package was not checked.' };
    else if (response.status === 429) value = { found: null, error: 'The registry is rate-limiting requests; try again later.' };
    else if (!response.ok) value = { found: null, error: `The registry answered ${response.status}.` };
    else {
      const info = lookup.read(lookup.text ? await response.text() : await response.json()) || {};
      value = { found: true, latestVersion: info.latestVersion ? String(info.latestVersion) : null, description: String(info.description || '').slice(0, 240), license: info.license ? String(info.license).slice(0, 80) : null };
    }
  } catch (error) {
    if (signal?.aborted) throw new ExecutionCancelledError();
    value = { found: null, error: error.name === 'TimeoutError' ? 'The registry lookup timed out.' : 'The registry could not be reached.' };
  }
  registryLookups.set(cacheId, { at: Date.now(), value });
  return value;
}
// Looks every registry package up once and tags each change with its lookup id.
async function describeRegistryPackages(items, run, project, execution = null) {
  const lookups = new Map();
  for (const item of items) {
    const directories = [join(run.worktreePath, item.directory), join(project.repoPath, item.directory)];
    for (const dependency of [...item.added, ...item.changed]) {
      const configuredRegistry = item.ecosystem === 'npm' ? npmRegistryFor(dependency.name, directories) : undefined;
      const npmRegistry = item.ecosystem === 'npm' ? publicNpmRegistry(configuredRegistry) : undefined;
      if (item.ecosystem === 'npm' && !npmRegistry) {
        dependency.privateRegistry = true;
        dependency.registryUrl = registryDisplay(configuredRegistry);
        dependency.lookupId = `npm-custom:${sha256(`${configuredRegistry}:${dependency.name}`).slice(0, 16)}`;
        lookups.set(dependency.lookupId, { skip: true, display: dependency.registryUrl });
        continue;
      }
      const lookup = registryLookup(item.ecosystem, { ...dependency, spec: dependency.spec ?? dependency.to }, { npmRegistry });
      if (!lookup) continue;
      dependency.lookupId = lookup.id;
      lookups.set(lookup.id, lookup);
    }
  }
  const results = await Promise.all([...lookups.entries()].map(async ([id, lookup]) => [id, lookup.skip
    ? { found: null, error: `Orbit did not contact ${lookup.display} automatically. Review this custom registry manually before approval.` }
    : await fetchRegistryInfo(lookup, execution?.entry?.controller?.signal)]));
  return Object.fromEntries(results);
}
// Ecosystems whose packages may come from somewhere other than the public
// registry, so "not found there" is not conclusive.
function stepToolAvailable(step, directory) {
  return step.command.includes('/') ? existsSync(join(directory, step.command)) : commandExists(step.command);
}
// Runs one install at a time per directory (two runs may share the main repo).
function runInstallSteps(directory, steps, execution = null, integrity = null) {
  const previous = dependencyInstalls.get(directory) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const label = steps.map(stepLabel).join(' && ');
    let output = '';
    for (const step of steps) {
      if (step.skipIfExists) {
        const target = join(directory, step.skipIfExists);
        if (pathEntryExists(target) && !lstatSync(target).isSymbolicLink()) continue;
      }
      if (!stepToolAvailable(step, directory)) return { ok: false, label, output: `${step.command} is not installed on this computer.` };
      const before = integrity?.beforeStep ? await integrity.beforeStep(step) : null;
      if (before?.ok === false) return { ok: false, label, output: before.output || 'Dependency inputs changed before installation.', changed: true, ...before };
      const result = await runCommand(step.command, step.args, {
        cwd: directory,
        timeout: INSTALL_TIMEOUT,
        env: restrictedExecutionEnv({ ...step.env }),
        signal: execution?.entry?.controller?.signal,
        onSpawn: execution ? child => registerOwnedExecutionChild(execution.runId, execution.entry, child) : undefined,
        onClose: execution ? child => unregisterOwnedExecutionChild(execution.runId, execution.entry, child) : undefined
      });
      if (result.aborted) throw new ExecutionCancelledError();
      output = `${output}${result.stdout}${result.stderr}`.slice(-4000);
      if (result.status !== 0) return { ok: false, label, output };
      const after = integrity?.afterStep ? await integrity.afterStep(step, before) : null;
      if (after?.ok === false) return { ok: false, label, output: after.output || 'Dependency inputs changed during installation.', changed: true, ...after };
    }
    return { ok: true, label, output };
  });
  dependencyInstalls.set(directory, next);
  return next;
}
const {
  dependencyChangeReview,
  dependencyScopeRecords,
  dependencyScriptPolicy,
  dependencySetupSnapshot,
  dependencySourceReview,
  gitIgnores
} = createDependencyScan({ dependencyFileRecord });
function dependencySetupRequest(project, plans) {
  const normalizedPlans = (plans || []).map(plan => ({
    ecosystem: plan.ecosystem,
    directory: plan.directory,
    command: plan.command,
    commandWithScripts: plan.commandWithScripts,
    scriptsDisabled: plan.scriptsDisabled === true,
    scriptsCanBeDisabled: plan.scriptsCanBeDisabled === true,
    requiresScriptsConsent: plan.requiresScriptsConsent === true,
    manualRegistry: plan.manualRegistry === true
  }));
  const inputs = dependencySetupSnapshot(project, plans);
  return { hash: sha256(JSON.stringify({ plans: normalizedPlans, inputs })), inputs };
}
// A newly connected project often declares dependencies that were never
// installed. Detection is read-only; installation only follows an explicit
// dependency approval and defaults to package scripts disabled.
function setupMemoryFile(project) {
  const id = String(project?.id || '').replace(/[^a-zA-Z0-9._-]/g, '');
  return id ? join(DATA, 'dependency-setup', `${id}.json`) : '';
}
function readSetupMemory(project) {
  const file = setupMemoryFile(project);
  if (!file || !existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function writeSetupMemory(project, memory) {
  const file = setupMemoryFile(project);
  if (!file) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(memory, null, 2)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
}
function projectDependencySetupPlans(project) {
  if (!project.repoPath || !existsSync(project.repoPath)) return [];
  assertDependencyTreeSafe(project.repoPath);
  const plans = [];
  for (const { directory, ecosystem } of detectProjects(project.repoPath)) {
    const setup = projectSetupRule(ecosystem);
    if (!setup || !ECOSYSTEMS[ecosystem]?.install) continue;
    const relativeDirectory = relative(project.repoPath, directory) || '.';
    let memoryKey = '';
    if (setup.memory) {
      const lockName = setupLockNames(setup).find(name => existsSync(join(directory, name)));
      if (!lockName) continue;
      memoryKey = setupMemoryKey(ecosystem, relativeDirectory, readFileSync(join(directory, lockName)));
      if (rememberedSetup(readSetupMemory(project), memoryKey)) continue;
    } else {
      if (pathEntryExists(join(directory, setup.folder)) || !gitIgnores(directory, setup.folder)) continue;
      if (setup.lockfile && !existsSync(join(directory, setup.lockfile))) continue;
    }
    if (ecosystem === 'npm' && !declaresDependencies(readManifestText(readFileSync(join(directory, 'package.json'), 'utf8')))) continue;
    if (ecosystem === 'python') {
      const tool = ECOSYSTEMS.python.toolFor(directory);
      const locked = { uv: 'uv.lock', poetry: 'poetry.lock', pipenv: 'Pipfile.lock', pdm: 'pdm.lock' }[tool];
      if (locked && !existsSync(join(directory, locked))) continue;
      if (tool === 'pip' && !['requirements.txt', 'requirements-dev.txt'].some(file => existsSync(join(directory, file))) && !pyprojectDependencies(directory).length) continue;
    }
    const dependencies = ecosystem === 'python' ? pyprojectDependencies(directory) : [];
    const enabledSteps = ECOSYSTEMS[ecosystem].install(directory, 'frozen', { ignoreScripts: false, dependencies });
    const restrictedSteps = ECOSYSTEMS[ecosystem].install(directory, 'frozen', { ignoreScripts: true, dependencies });
    const enabledCommand = enabledSteps.map(stepLabel).join(' && ');
    const restrictedCommand = restrictedSteps.map(stepLabel).join(' && ');
    const fetchesOnly = setup.fetchesOnly === true;
    const runsCode = setup.runsCode === true;
    const scriptsCanBeDisabled = !runsCode && (fetchesOnly || !ECOSYSTEMS[ecosystem].scriptWarning || installStepSignature(enabledSteps) !== installStepSignature(restrictedSteps));
    const scriptsDisabled = !runsCode && (fetchesOnly || !ECOSYSTEMS[ecosystem].scriptWarning || scriptsCanBeDisabled);
    const requiresScriptsConsent = runsCode || (!fetchesOnly && Boolean(ECOSYSTEMS[ecosystem].scriptWarning) && !scriptsCanBeDisabled);
    const sourceReview = dependencySourceReview(project.repoPath, [{ ecosystem, directory: relative(project.repoPath, directory) || '.' }]);
    const manualRegistry = sourceReview.customIndexes.includes(ecosystem);
    plans.push({
      ecosystem,
      directory: relative(project.repoPath, directory) || '.',
      command: restrictedCommand,
      commandWithScripts: enabledCommand,
      scriptsDisabled,
      scriptsCanBeDisabled,
      requiresScriptsConsent,
      manualRegistry,
      sourceInputs: sourceReview.inputs,
      ...(memoryKey ? { memoryKey } : {})
    });
  }
  return plans;
}
async function ensureProjectDependencies(project, plans, execution = null, { allowScripts = false, allowPackageCode = false, approvedHash = null } = {}) {
  const results = [];
  let setupBaselineInputs = [];
  if (approvedHash) {
    const current = dependencySetupRequest(project, plans);
    if (current.hash !== approvedHash) {
      return [{ ok: false, ecosystem: 'setup', directory: '.', label: 'dependency setup integrity check', changed: true, currentHash: current.hash, currentInputs: current.inputs, output: 'Dependency manifests, lockfiles, configuration, or commands changed after approval. Review the updated setup before installing.' }];
    }
    setupBaselineInputs = current.inputs;
  }
  for (const plan of plans || []) {
    if (plan.manualRegistry) {
      results.push({ ok: false, ecosystem: plan.ecosystem, directory: plan.directory, label: plan.command, output: 'Orbit will not automatically use a custom or credential-bearing package registry. Install these dependencies manually in the project, then retry.' });
      continue;
    }
    if (plan.requiresScriptsConsent && !allowScripts && !allowPackageCode) {
      results.push({ ok: false, ecosystem: plan.ecosystem, directory: plan.directory, label: plan.command, output: 'This package manager cannot reliably disable package install code. Approve the separately warned “allow package scripts” option, or install the dependencies manually.' });
      continue;
    }
    const directory = join(project.repoPath, plan.directory);
    const latest = dependencySetupRequest(project, plans);
    if (approvedHash && JSON.stringify(latest.inputs) !== JSON.stringify(setupBaselineInputs)) {
      results.push({ ok: false, ecosystem: plan.ecosystem, directory: plan.directory, label: 'dependency setup integrity check', changed: true, currentHash: latest.hash, currentInputs: latest.inputs, output: 'Dependency manifests, lockfiles, configuration, package manager, or commands changed immediately before installation. Review the updated setup.' });
      break;
    }
    const ignoreScripts = plan.requiresScriptsConsent ? false : !allowScripts;
    const steps = lockInstallStepsToReviewedSources(plan.ecosystem, ECOSYSTEMS[plan.ecosystem].install(directory, 'frozen', { ignoreScripts, dependencies: plan.ecosystem === 'python' ? pyprojectDependencies(directory) : [] }), join(EXECUTION_HOME, 'composer'));
    const result = await runInstallSteps(directory, steps, execution, approvedHash ? {
      beforeStep: () => {
        const current = dependencySetupRequest(project, plans);
        if (JSON.stringify(current.inputs) !== JSON.stringify(setupBaselineInputs)) {
          return {
            ok: false,
            currentHash: current.hash,
            currentInputs: current.inputs,
            output: 'Dependency manifests, lockfiles, configuration, package manager, or commands changed immediately before installation. Review the updated setup.'
          };
        }
        return { ok: true };
      },
      afterStep: () => {
        const current = dependencySetupRequest(project, plans);
        if (!dependencySnapshotsOnlyLockfilesChanged(setupBaselineInputs, current.inputs)) {
          return {
            ok: false,
            currentHash: current.hash,
            currentInputs: current.inputs,
            output: 'The package manager changed a dependency manifest or configuration file. Review the new bytes before continuing.'
          };
        }
        setupBaselineInputs = current.inputs;
        return { ok: true };
      }
    } : null);
    if (execution) assertExecutionCurrent(execution.runId, execution.entry);
    results.push({ ...result, ecosystem: plan.ecosystem, directory: plan.directory });
    if (!result.ok) break;
  }
  if (approvedHash && results.every(result => result.ok)) {
    const after = dependencySetupRequest(project, plans);
    if (JSON.stringify(after.inputs) !== JSON.stringify(setupBaselineInputs)) {
      results.push({ ok: false, ecosystem: 'setup', directory: '.', label: 'post-install dependency integrity check', changed: true, currentHash: after.hash, currentInputs: after.inputs, output: 'The package manager changed a manifest or configuration file after approval. Review those new changes before any project code runs.' });
    }
  }
  if (results.length && results.every(result => result.ok)) {
    const remembered = (plans || []).filter(plan => plan.memoryKey && results.some(result => result.ok && result.ecosystem === plan.ecosystem && result.directory === plan.directory));
    if (remembered.length) {
      let memory = readSetupMemory(project);
      for (const plan of remembered) memory = rememberSetup(memory, plan.memoryKey);
      writeSetupMemory(project, memory);
    }
  }
  return results;
}
const INSTALL_DIR_CANDIDATES = ['node_modules', '.venv', 'vendor', 'deps', '_build', '.dart_tool'];
// Returns 'continue' when the gate may build and test, or 'paused' when the run
// now waits for the user (or failed to install what they approved).
async function reviewDependencyChanges(run, project, execution = null) {
  const items = collectDependencyChanges(run, project);
  if (!items.length) {
    const plans = projectDependencySetupPlans(project);
    if (!plans.length) return 'continue';
    const setupRequest = dependencySetupRequest(project, plans);
    const hash = setupRequest.hash;
    const approval = run.dependencyApproval;
    if (!approval || approval.hash !== hash) {
      run.dependencyRequest = {
        hash,
        manifests: [],
        setupPlans: plans,
        setupInputs: setupRequest.inputs,
        registry: {},
        customIndexes: [],
        requestedAt: new Date().toISOString(),
        previouslyRejected: run.dependencyRejection?.hash === hash
      };
      run.status = 'awaiting_dependency_approval';
      run.gateStatus = 'dependency_approval';
      run.gateMessage = 'Packages are listed but not installed yet. Nothing runs until you say yes.';
      run.finishedAt = new Date().toISOString();
      const saved = execution ? saveOwnedRun(run, execution.entry) : (saveRun(run), true);
      if (!saved) throw new ExecutionCancelledError();
      notifyMac('Orbit', `${project.name}: dependency setup requires approval.`);
      notifyTelegramDependencyRequest(run, project);
      return 'paused';
    }
    if (approval.installed) return 'continue';
    const setups = await ensureProjectDependencies(project, plans, execution, { allowScripts: approval.allowScripts === true, allowPackageCode: approval.allowPackageCode === true, approvedHash: approval.hash });
    if (setups.length) {
      run.dependencySetup = setups.map(setup => ({ ok: setup.ok, ecosystem: setup.ecosystem, command: setup.label, directory: setup.directory, output: setup.ok ? undefined : summarizeInstallError(setup.output) }));
      appendFileSync(join(RUNS_DIR, `${run.id}.log`), `\nORBIT_DEPENDENCY_SETUP:\n${setups.map(setup => `${setup.directory}: ${setup.label} → ${setup.ok ? 'installed' : setup.output}`).join('\n')}\n`);
    }
    const failed = setups.find(setup => !setup.ok);
    if (failed) {
      const installError = { command: failed.label, path: failed.directory, summary: summarizeInstallError(failed.output), at: new Date().toISOString() };
      delete run.dependencyApproval;
      const refreshedSetup = dependencySetupRequest(project, plans);
      run.dependencyRequest = { hash: failed.currentHash || refreshedSetup.hash, manifests: [], setupPlans: plans, setupInputs: failed.currentInputs || refreshedSetup.inputs, registry: {}, customIndexes: [], installError, requestedAt: new Date().toISOString() };
      run.status = 'awaiting_dependency_approval';
      run.gateStatus = 'dependency_approval';
      run.gateMessage = `Installing the approved project dependencies failed: ${installError.summary}`;
      const saved = execution ? saveOwnedRun(run, execution.entry) : (saveRun(run), true);
      if (!saved) throw new ExecutionCancelledError();
      return 'paused';
    }
    approval.installed = true;
    approval.installedAt = new Date().toISOString();
    if (execution) saveOwnedRun(run, execution.entry); else saveRun(run);
    return 'continue';
  }
  let review = dependencyChangeReview(run, items);
  const hash = review.hash;
  const approval = run.dependencyApproval;
  if (approval && (approval.hash === hash || approval.acceptedHashes?.includes(hash))) {
    if (approval.installed) return 'continue';
    const groups = new Map();
    for (const item of items) {
      if (item.kind !== 'manifest' || !ECOSYSTEMS[item.ecosystem].install) continue;
      groups.set(`${item.ecosystem}\u0000${item.directory}`, { ecosystem: item.ecosystem, directory: item.directory, path: item.path });
    }
    run.orbitInstallDirs = run.orbitInstallDirs || [];
    for (const group of groups.values()) {
      // Re-read every manifest/config/lock byte at the last possible moment.
      // Approval is invalid if the package manager, source, mode, file type, or
      // any other reviewed input moved while Orbit was waiting.
      review = dependencyChangeReview(run, collectDependencyChanges(run, project));
      if (!(approval.hash === review.hash || approval.acceptedHashes?.includes(review.hash))) {
        delete run.dependencyApproval;
        await pauseForDependencyApproval(run, project, review.items, review.hash, { sourceInputs: review.sourceInputs, customIndexes: review.customIndexes, integrityChanged: true }, execution);
        run.gateMessage = 'Dependency files or package sources changed after approval. Review the current request before Orbit installs anything.';
        if (execution) saveOwnedRun(run, execution.entry); else saveRun(run);
        return 'paused';
      }
      const directory = join(run.worktreePath, group.directory);
      // Replace Orbit's links to the main repo's packages with a real install.
      detachPreviewDependencies(INSTALL_DIR_CANDIDATES.map(name => join(directory, name)));
      const existing = new Set(INSTALL_DIR_CANDIDATES.filter(name => pathEntryExists(join(directory, name))));
      const policy = dependencyScriptPolicy(group.ecosystem, directory, 'update');
      if (policy.requiresScriptsConsent && approval.allowScripts !== true) {
        delete run.dependencyApproval;
        await pauseForDependencyApproval(run, project, review.items, review.hash, { sourceInputs: review.sourceInputs, customIndexes: review.customIndexes, integrityChanged: true }, execution);
        run.gateMessage = 'This package manager cannot disable install-time code. Explicit package-script consent is required before installation.';
        if (execution) saveOwnedRun(run, execution.entry); else saveRun(run);
        return 'paused';
      }
      const steps = lockInstallStepsToReviewedSources(group.ecosystem, ECOSYSTEMS[group.ecosystem].install(directory, 'update', { ignoreScripts: approval.allowScripts !== true, dependencies: group.ecosystem === 'python' ? pyprojectDependencies(directory) : [] }), join(EXECUTION_HOME, 'composer'));
      const allowedLockfiles = expectedInstallLockfiles(group.ecosystem, group.directory, directory);
      const result = await runInstallSteps(directory, steps, execution, {
        beforeStep: () => {
          const current = dependencyChangeReview(run, collectDependencyChanges(run, project));
          if (current.hash !== review.hash) {
            review = current;
            return {
              ok: false,
              currentHash: current.hash,
              currentInputs: current.sourceInputs,
              output: 'Dependency files or package sources changed immediately before installation. Review the current request.'
            };
          }
          return { ok: true };
        },
        afterStep: () => {
          const current = dependencyChangeReview(run, collectDependencyChanges(run, project));
          if (!dependencySnapshotsOnlyLockfilesChanged(review.sourceInputs, current.sourceInputs, allowedLockfiles)) {
            review = current;
            return {
              ok: false,
              currentHash: current.hash,
              currentInputs: current.sourceInputs,
              output: 'The package manager changed a dependency manifest or configuration file. Review the new bytes before continuing.'
            };
          }
          review = current;
          return { ok: true };
        }
      });
      if (execution) assertExecutionCurrent(execution.runId, execution.entry);
      const created = INSTALL_DIR_CANDIDATES.filter(name => !existing.has(name) && pathEntryExists(join(directory, name)));
      appendFileSync(join(RUNS_DIR, `${run.id}.log`), `\nORBIT_DEPENDENCY_INSTALL (${result.label}) in ${group.directory}: ${result.ok ? 'ok' : result.output}\n`);
      if (!result.ok) {
        // Back to the reviewer with the error: they can retry, or reject so the
        // agent continues without the package (e.g. one that does not exist).
        for (const name of created) rmSync(join(directory, name), { recursive: true, force: true });
        const installError = { command: result.changed ? 'dependency integrity check' : result.label, path: group.path, summary: summarizeInstallError(result.output), at: new Date().toISOString() };
        delete run.dependencyApproval;
        await pauseForDependencyApproval(run, project, review.items, review.hash, { installError, sourceInputs: review.sourceInputs, customIndexes: review.customIndexes, integrityChanged: result.changed === true }, execution);
        run.gateMessage = result.changed
          ? 'Dependency files changed at the install boundary. A new approval is required.'
          : `Installing the approved dependencies failed: ${installError.summary}`;
        if (execution) {
          assertExecutionCurrent(execution.runId, execution.entry);
          saveOwnedRun(run, execution.entry);
        } else saveRun(run);
        return 'paused';
      }
      // Folders Orbit created for packages must never be merged.
      for (const name of created) {
        const path = relative(run.worktreePath, join(directory, name));
        if (!run.orbitInstallDirs.includes(path)) run.orbitInstallDirs.push(path);
      }
      const groupReview = dependencyChangeReview(run, collectDependencyChanges(run, project));
      if (groupReview.hash !== review.hash) {
        delete run.dependencyApproval;
        await pauseForDependencyApproval(run, project, groupReview.items, groupReview.hash, {
          sourceInputs: groupReview.sourceInputs,
          customIndexes: groupReview.customIndexes,
          integrityChanged: true,
          installError: { command: 'post-install integrity check', path: group.path, summary: 'The package manager changed a manifest or configuration file. Review the new bytes before continuing.', at: new Date().toISOString() }
        }, execution);
        run.gateMessage = 'The approved install changed a dependency manifest or configuration file. A new approval is required.';
        if (execution) saveOwnedRun(run, execution.entry); else saveRun(run);
        return 'paused';
      }
      approval.acceptedHashes = [...new Set([...(approval.acceptedHashes || []), hash, groupReview.hash])];
      review = groupReview;
    }
    approval.installed = true;
    approval.installedAt = new Date().toISOString();
    const afterReview = dependencyChangeReview(run, collectDependencyChanges(run, project));
    if (afterReview.hash !== review.hash) {
      delete run.dependencyApproval;
      await pauseForDependencyApproval(run, project, afterReview.items, afterReview.hash, {
        sourceInputs: afterReview.sourceInputs,
        customIndexes: afterReview.customIndexes,
        integrityChanged: true,
        installError: { command: 'post-install integrity check', path: '.', summary: 'The package manager changed a manifest or configuration file. Review the new bytes before continuing.', at: new Date().toISOString() }
      }, execution);
      run.gateMessage = 'The approved install changed a dependency manifest or configuration file. A new approval is required.';
      if (execution) saveOwnedRun(run, execution.entry); else saveRun(run);
      return 'paused';
    }
    // A package manager may deterministically create/update lockfiles. Only
    // that narrow result receives a derived accepted fingerprint.
    approval.acceptedHashes = [...new Set([...(approval.acceptedHashes || []), hash, afterReview.hash])];
    if (execution) {
      assertExecutionCurrent(execution.runId, execution.entry);
      saveOwnedRun(run, execution.entry);
    } else saveRun(run);
    return 'continue';
  }
  await pauseForDependencyApproval(run, project, review.items, review.hash, { sourceInputs: review.sourceInputs, customIndexes: review.customIndexes }, execution);
  return 'paused';
}
async function pauseForDependencyApproval(run, project, items, hash, extra = {}, execution = null) {
  for (const item of items) {
    const definition = ECOSYSTEMS[item.ecosystem];
    item.ecosystemLabel = definition.label;
    item.registryLabel = definition.registry;
    if (item.kind !== 'manifest') continue;
    if (!definition.install) { item.installCommand = null; item.installNote = 'Resolved during the build check.'; continue; }
    const directory = join(run.worktreePath, item.directory);
    const dependencies = item.ecosystem === 'python' ? pyprojectDependencies(directory) : [];
    item.installCommand = definition.install(directory, 'update', { ignoreScripts: false, dependencies }).map(stepLabel).join(' && ');
    const withoutScripts = definition.install(directory, 'update', { ignoreScripts: true, dependencies }).map(stepLabel).join(' && ');
    if (withoutScripts !== item.installCommand) item.installCommandWithoutScripts = withoutScripts;
    Object.assign(item, dependencyScriptPolicy(item.ecosystem, directory, 'update'));
    item.scriptWarning = definition.scriptWarning || '';
  }
  const registry = await describeRegistryPackages(items, run, project, execution);
  if (execution) assertExecutionCurrent(execution.runId, execution.entry);
  run.dependencyRequest = {
    hash,
    manifests: items,
    registry,
    ...extra,
    sourceInputs: extra.sourceInputs || [],
    customIndexes: [...new Set([...(extra.customIndexes || []), ...customIndexEcosystems(items)])],
    requestedAt: new Date().toISOString(),
    previouslyRejected: run.dependencyRejection?.hash === hash
  };
  run.changedFiles = changedFiles(run.worktreePath);
  run.status = 'awaiting_dependency_approval';
  run.gateStatus = 'dependency_approval';
  const count = items.reduce((total, item) => total + item.added.length + item.changed.length + item.scripts.length + (item.raw ? 1 : 0), 0);
  run.gateMessage = `The agent wants ${count} dependency change${count === 1 ? '' : 's'}. Nothing is installed until you approve.`;
  run.finishedAt = new Date().toISOString();
  const saved = execution ? saveOwnedRun(run, execution.entry) : (saveRun(run), true);
  if (!saved) throw new ExecutionCancelledError();
  notifyMac('Orbit', `${project.name}: an agent is asking to change dependencies.`);
  notifyTelegramDependencyRequest(run, project);
}
// Symlinks named node_modules/.env.local that a branch adds (e.g. an agent ran
// `git add -A` while Orbit's links were present).
async function authorizePreviewDependencies(source, project) {
  if (source.runId) {
    const run = getRun(source.runId);
    if (!run) return { ok: false, status: 404, error: 'The preview run no longer exists.' };
    if (run.status !== 'awaiting_review' || activeProcesses.has(run.id)) return { ok: false, status: 409, blocked: true, reason: 'run_active', error: 'Wait for this agent and Completion Gate to finish before starting its preview.' };
    const generation = run.executionGeneration || null;
    const items = collectDependencyChanges(run, project);
    if (items.length) {
      const review = dependencyChangeReview(run, items);
      const hash = review.hash;
      const approved = run.dependencyApproval && run.dependencyApproval.installed && (run.dependencyApproval.hash === hash || run.dependencyApproval.acceptedHashes?.includes(hash));
      if (!approved) {
        const dependencyRequest = run.dependencyRequest?.hash === hash
          ? run.dependencyRequest
          : { hash, manifests: review.items, registry: {}, sourceInputs: review.sourceInputs, customIndexes: [...new Set([...review.customIndexes, ...customIndexEcosystems(review.items)])], requestedAt: null };
        return {
          ok: false,
          status: 409,
          blocked: true,
          reason: 'dependency_approval',
          runId: run.id,
          dependencyRequest,
          error: 'Review and approve the dependency changes before Orbit starts this preview.'
        };
      }
    }
    const current = getRun(run.id);
    if (!current || current.status !== 'awaiting_review' || activeProcesses.has(run.id) || (current.executionGeneration || null) !== generation) {
      return { ok: false, status: 409, blocked: true, reason: 'run_changed', error: 'The run changed while Orbit prepared the preview. Try again after it finishes.' };
    }
    return { ok: true, run: current };
  }
  const plans = projectDependencySetupPlans(project);
  if (plans.length) {
    const setupRequest = dependencySetupRequest(project, plans);
    return {
      ok: false,
      status: 409,
      blocked: true,
      reason: 'project_dependency_approval',
      setupPlans: plans,
      setupInputs: setupRequest.inputs,
      setupHash: setupRequest.hash,
      approvalEndpoint: `/api/projects/${project.id}/dependencies/prepare`,
      error: 'This project declares packages that are not installed yet. Approve dependency setup before launching its code.'
    };
  }
  return { ok: true };
}

return { collectDependencyChanges, stepToolAvailable, dependencyChangeReview, dependencySetupRequest, projectDependencySetupPlans, ensureProjectDependencies, reviewDependencyChanges, authorizePreviewDependencies };
}
