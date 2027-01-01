import { lstatSync, readdirSync, realpathSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { dependencyRequestHash, installStepSignature, npmConfigIsPublicOnly, officialSourceUrl } from './dependency-gate.mjs';
import { ECOSYSTEMS, classifyPath, pyprojectDependencies } from './ecosystems.mjs';

export function createDependencyScan({ dependencyFileRecord }) {
  function gitIgnores(directory, name) {
    return spawnSync('git', ['-C', directory, 'check-ignore', '-q', `${name}/`], { encoding: 'utf8' }).status === 0;
  }

  const DEPENDENCY_SNAPSHOT_MAX_FILES = 2048;
  const DEPENDENCY_SNAPSHOT_MAX_BYTES = 64 * 1024 * 1024;

  function dependencyScopeRecords(rootPath, scopes) {
    const root = realpathSync(rootPath);
    const records = new Map();
    let totalBytes = 0;
    let inspectedEntries = 0;
    const startedAt = Date.now();
    const skippedDirectories = new Set(['.git', 'node_modules', '.venv', 'vendor', 'target', 'deps', '_build', '.dart_tool', '.build']);
    for (const scope of scopes || []) {
      const directory = resolve(root, scope.directory || '.');
      if (directory !== root && !directory.startsWith(`${root}${sep}`)) throw new Error('Unsafe dependency setup directory.');
      const queue = [{ path: directory, depth: 0 }];
      while (queue.length) {
        const current = queue.shift();
        if (current.depth > 12) throw new Error('Dependency configuration is nested too deeply for automatic setup.');
        let names;
        try { names = readdirSync(current.path); }
        catch (error) { throw new Error(`Orbit could not inspect dependency configuration: ${error.message}`); }
        for (const name of names) {
          inspectedEntries += 1;
          if (inspectedEntries > 50_000 || Date.now() - startedAt > 2_000) throw new Error('Dependency configuration scan exceeded the safe inspection limit.');
          if (skippedDirectories.has(name)) continue;
          const absolute = join(current.path, name);
          const candidate = relative(root, absolute).replaceAll('\\', '/');
          const info = classifyPath(candidate);
          let stat;
          try { stat = lstatSync(absolute); }
          catch (error) { throw new Error(`Orbit could not inspect dependency path ${candidate}: ${error.message}`); }
          if (stat.isSymbolicLink()) {
            if (info) throw new Error(`Dependency configuration cannot be a symbolic link: ${candidate}`);
            continue;
          }
          if (stat.isDirectory()) {
            if (info) throw new Error(`Dependency configuration must be a regular file: ${candidate}`);
            queue.push({ path: absolute, depth: current.depth + 1 });
            continue;
          }
          if (!info || info.ecosystem !== scope.ecosystem) continue;
          if (!stat.isFile()) throw new Error(`Dependency configuration must be a regular file: ${candidate}`);
          if (records.size >= DEPENDENCY_SNAPSHOT_MAX_FILES) throw new Error('Too many dependency configuration files for automatic setup.');
          const record = dependencyFileRecord(root, candidate, info);
          totalBytes += record.bytes.length;
          if (totalBytes > DEPENDENCY_SNAPSHOT_MAX_BYTES) throw new Error('Dependency configuration is too large for automatic setup.');
          records.set(candidate, record);
        }
      }
    }
    return [...records.values()].sort((a, b) => a.snapshot.path.localeCompare(b.snapshot.path));
  }

  function dependencySourceReview(rootPath, scopes) {
    const records = dependencyScopeRecords(rootPath, scopes);
    const manual = new Set();
    for (const record of records) {
      const { ecosystem, kind, path } = record.snapshot;
      const text = record.bytes.toString('utf8');
      if (kind === 'config') {
        const safeNpmConfig = ecosystem === 'npm' && basename(path) === '.npmrc' && npmConfigIsPublicOnly(text);
        if (!safeNpmConfig) manual.add(ecosystem);
        continue;
      }
      if (kind !== 'manifest') continue;
      const info = classifyPath(path);
      if (!info?.parse) continue;
      let parsed;
      try { parsed = info.parse(text); }
      catch { continue; }
      for (const entry of parsed.entries || []) {
        if (entry.source === 'private') { manual.add(ecosystem); continue; }
        if (['index', 'repository', 'source override'].includes(entry.section)) {
          const candidate = entry.spec || entry.name;
          if (!officialSourceUrl(ecosystem, candidate)) manual.add(ecosystem);
        }
      }
    }
    return { inputs: records.map(record => record.snapshot), customIndexes: [...manual].sort() };
  }

  function dependencyScriptPolicy(ecosystem, directory, mode = 'update') {
    const definition = ECOSYSTEMS[ecosystem];
    if (!definition?.install) return { scriptsCanBeDisabled: !definition?.scriptWarning, requiresScriptsConsent: Boolean(definition?.scriptWarning) };
    const dependencies = ecosystem === 'python' ? pyprojectDependencies(directory) : [];
    const enabled = definition.install(directory, mode, { ignoreScripts: false, dependencies });
    const restricted = definition.install(directory, mode, { ignoreScripts: true, dependencies });
    const scriptsCanBeDisabled = !definition.scriptWarning || installStepSignature(enabled) !== installStepSignature(restricted);
    return { scriptsCanBeDisabled, requiresScriptsConsent: Boolean(definition.scriptWarning) && !scriptsCanBeDisabled };
  }

  function dependencyChangeReview(run, items) {
    const scopes = [...new Map(items.map(item => [`${item.ecosystem}\0${item.directory}`, { ecosystem: item.ecosystem, directory: item.directory }])).values()];
    for (const item of items) {
      const directory = join(run.worktreePath, item.directory);
      Object.assign(item, dependencyScriptPolicy(item.ecosystem, directory));
    }
    const sources = dependencySourceReview(run.worktreePath, scopes);
    return {
      items,
      sourceInputs: sources.inputs,
      customIndexes: sources.customIndexes,
      hash: dependencyRequestHash(items, { sourceInputs: sources.inputs })
    };
  }

  // Bind a setup approval to the exact manifests, lockfiles, and package-manager
  // configuration that the reviewer saw. The snapshot is recomputed immediately
  // before installation, so a late edit cannot reuse an earlier approval.
  function dependencySetupSnapshot(project, plans) {
    return dependencyScopeRecords(project.repoPath, plans).map(record => record.snapshot);
  }

  return {
    dependencyChangeReview,
    dependencyScopeRecords,
    dependencyScriptPolicy,
    dependencySetupSnapshot,
    dependencySourceReview,
    gitIgnores
  };
}
