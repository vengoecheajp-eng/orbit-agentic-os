import os from 'node:os';
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { gitConfigEntriesFromList, gitPolicyViolations, isAbsoluteSafePath, neutralizedFilterArgs } from './git-policy.mjs';

export function createExecutionBox({ executionHome }) {
  const EXECUTION_HOME = executionHome;
  const SAFE_EXECUTION_ENV_KEYS = ['PATH', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'LC_ALL', 'TZ'];
  function restrictedExecutionEnv(extra = {}) {
    const env = {};
    for (const key of SAFE_EXECUTION_ENV_KEYS) {
      if (typeof process.env[key] === 'string') env[key] = process.env[key];
    }
    return {
      ...env,
      HOME: EXECUTION_HOME,
      USER: 'orbit-runner',
      LOGNAME: 'orbit-runner',
      CI: 'true',
      BROWSER: 'none',
      NO_COLOR: '1',
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      npm_config_userconfig: '/dev/null',
      npm_config_update_notifier: 'false',
      PIP_DISABLE_PIP_VERSION_CHECK: '1',
      ...extra
    };
  }
  const SAFE_NETWORK_ENV_KEYS = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'ALL_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS'];
  const PROVIDER_CLI_ENV_KEYS = Object.freeze({
    codex: ['CODEX_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL'],
    claude: ['CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS']
  });
  function copyAllowedEnvironment(target, keys) {
    for (const key of keys) {
      if (typeof process.env[key] === 'string' && process.env[key]) target[key] = process.env[key];
    }
    return target;
  }
  function copySafeNetworkEnvironment(target) {
    for (const key of SAFE_NETWORK_ENV_KEYS) {
      const value = process.env[key];
      if (typeof value !== 'string' || !value) continue;
      if (/_PROXY$/i.test(key) && key !== 'NO_PROXY') {
        try {
          const url = new URL(value);
          if (url.username || url.password) continue;
        } catch { continue; }
      }
      target[key] = value;
    }
    return target;
  }
  // Provider CLIs need their own authenticated session directory, but an agent
  // must never receive Orbit's Telegram, GitHub, deployment, database, or other
  // provider credentials. HOME remains isolated; only the selected provider's
  // explicit session/auth variables and safe network settings cross the boundary.
  function providerCliExecutionEnv(provider, extra = {}) {
    const env = restrictedExecutionEnv();
    copySafeNetworkEnvironment(env);
    copyAllowedEnvironment(env, PROVIDER_CLI_ENV_KEYS[provider] || []);
    if (provider === 'codex') env.CODEX_HOME = process.env.CODEX_HOME || join(os.homedir(), '.codex');
    if (provider === 'claude') env.CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || join(os.homedir(), '.claude');
    return { ...env, ...extra };
  }
  const MAX_GIT_CONFIG_BYTES = 4 * 1024 * 1024;
  const GIT_FALSE_PROGRAM = process.platform === 'win32' ? 'cmd /c exit 1' : '/usr/bin/false';
  function isolatedGitEnvironment(extra = {}) {
    const env = restrictedExecutionEnv({
      GIT_ATTR_NOSYSTEM: '1',
      GIT_NO_LAZY_FETCH: '1',
      GIT_OPTIONAL_LOCKS: '0',
      GIT_ASKPASS: GIT_FALSE_PROGRAM,
      SSH_ASKPASS: GIT_FALSE_PROGRAM,
      GCM_INTERACTIVE: 'never'
    });
    // Callers may opt in to a temporary index, but never redirect repository
    // discovery, objects, refs, configuration, credentials, or hooks.
    if (typeof extra.GIT_INDEX_FILE === 'string' && isAbsoluteSafePath(extra.GIT_INDEX_FILE)) env.GIT_INDEX_FILE = extra.GIT_INDEX_FILE;
    return env;
  }
  function rawGit(directory, args, options = {}) {
    const { env: requestedEnv = {}, ...spawnOptions } = options;
    return spawnSync('git', [
      '--no-replace-objects',
      '-c', 'core.hooksPath=/dev/null',
      '-c', 'commit.gpgSign=false',
      '-c', 'core.fsmonitor=false',
      '-c', 'core.untrackedCache=false',
      '-c', 'core.attributesFile=/dev/null',
      '-c', 'credential.helper=',
      '-c', 'credential.interactive=never',
      '-c', 'protocol.file.allow=never',
      '-c', 'diff.external=',
      '-C', directory,
      ...args
    ], {
      encoding: 'utf8',
      ...spawnOptions,
      env: isolatedGitEnvironment(requestedEnv)
    });
  }
  function safeGitConfigEntries(configPath) {
    if (!existsSync(configPath)) return [];
    const entry = lstatSync(configPath);
    if (!entry.isFile() || entry.isSymbolicLink() || entry.size > MAX_GIT_CONFIG_BYTES) {
      const error = new Error(`Unsafe Git configuration file: ${configPath}`);
      error.code = 'ORBIT_UNSAFE_GIT_CONFIG';
      throw error;
    }
    const canonical = realpathSync(configPath);
    if (canonical !== resolve(configPath)) {
      const error = new Error(`Git configuration escaped its expected path: ${configPath}`);
      error.code = 'ORBIT_UNSAFE_GIT_CONFIG';
      throw error;
    }
    const result = rawGit(dirname(configPath), ['config', '--file', configPath, '--no-includes', '-z', '--list'], { encoding: null, maxBuffer: MAX_GIT_CONFIG_BYTES + 1 });
    if (result.status !== 0 || result.error) {
      const error = new Error('Could not inspect repository Git configuration safely.');
      error.code = 'ORBIT_UNSAFE_GIT_CONFIG';
      throw error;
    }
    const output = Buffer.from(result.stdout || '');
    return gitConfigEntriesFromList(output, MAX_GIT_CONFIG_BYTES);
  }
  function readDotGitTarget(workTree) {
    const dotGit = join(workTree, '.git');
    const entry = lstatSync(dotGit);
    if (entry.isDirectory() && !entry.isSymbolicLink()) return realpathSync(dotGit);
    if (!entry.isFile() || entry.isSymbolicLink() || entry.size > 4096) throw new Error('The repository .git entry is not a safe directory or gitdir file.');
    let descriptor;
    try {
      descriptor = openSync(dotGit, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      const before = fstatSync(descriptor);
      const content = readFileSync(descriptor, 'utf8');
      const after = fstatSync(descriptor);
      if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || !content.startsWith('gitdir: ')) throw new Error('The repository gitdir file changed during inspection.');
      const target = content.slice(8).trim();
      if (!target || /[\u0000-\u001f\u007f]/u.test(target)) throw new Error('The repository gitdir file is malformed.');
      return realpathSync(resolve(workTree, target));
    } finally {
      if (descriptor !== undefined) closeSync(descriptor);
    }
  }
  function resolveSafeGitContext(directory, { allowUnsafeConfig = false } = {}) {
    const workTree = realpathSync(directory);
    if (!lstatSync(workTree).isDirectory()) throw new Error('Git work tree is not a directory.');
    const expectedGitDir = readDotGitTarget(workTree);
    const gitDirResult = rawGit(workTree, ['rev-parse', '--absolute-git-dir']);
    const commonDirResult = rawGit(workTree, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    if (gitDirResult.status !== 0 || commonDirResult.status !== 0) throw new Error('Could not resolve the selected Git repository safely.');
    const gitDir = realpathSync(gitDirResult.stdout.trim());
    const commonDir = realpathSync(commonDirResult.stdout.trim());
    if (gitDir !== expectedGitDir || (gitDir !== commonDir && !gitDir.startsWith(`${commonDir}${sep}worktrees${sep}`))) {
      throw new Error('Git resolved outside the selected repository metadata.');
    }
    const entries = [
      ...safeGitConfigEntries(join(commonDir, 'config')),
      ...safeGitConfigEntries(join(gitDir, 'config.worktree'))
    ];
    const violations = gitPolicyViolations(entries);
    if (!allowUnsafeConfig && violations.length) {
      const error = new Error(`Unsafe repository Git configuration: ${violations.map(item => item.key).join(', ')}. Remove repository filters, merge drivers, core.worktree, and active fsmonitor settings before Orbit continues.`);
      error.code = 'ORBIT_UNSAFE_GIT_CONFIG';
      error.violations = violations;
      throw error;
    }
    // Pin both sides explicitly so a repository-local core.worktree value
    // cannot redirect this identity check. The value remains recorded as a
    // policy violation, but safely isolated merge/review operations can proceed.
    const topLevelResult = rawGit(workTree, [`--git-dir=${gitDir}`, `--work-tree=${workTree}`, 'rev-parse', '--show-toplevel']);
    if (topLevelResult.status !== 0 || realpathSync(topLevelResult.stdout.trim()) !== workTree) throw new Error('Git work tree does not match the selected repository root.');
    const workTreeStat = lstatSync(workTree);
    const gitDirStat = lstatSync(gitDir);
    return {
      workTree,
      gitDir,
      commonDir,
      workTreeDev: Number(workTreeStat.dev),
      workTreeIno: Number(workTreeStat.ino),
      gitDirDev: Number(gitDirStat.dev),
      gitDirIno: Number(gitDirStat.ino),
      violations
    };
  }
  function validatePinnedGitContext(context) {
    const currentWorkTree = lstatSync(context.workTree);
    const currentGitDir = lstatSync(context.gitDir);
    if (Number(currentWorkTree.dev) !== context.workTreeDev || Number(currentWorkTree.ino) !== context.workTreeIno
      || Number(currentGitDir.dev) !== context.gitDirDev || Number(currentGitDir.ino) !== context.gitDirIno
      || readDotGitTarget(context.workTree) !== context.gitDir) {
      throw new Error('The Git repository identity changed during this operation.');
    }
  }
  function mergeGit(directory, args, options = {}) {
    const { gitContext = null, env: requestedEnv = {}, ...spawnOptions } = options;
    const context = gitContext || resolveSafeGitContext(directory);
    validatePinnedGitContext(context);
    const neutralizedFilters = neutralizedFilterArgs(context.violations);
    return spawnSync('git', [
      '--no-replace-objects',
      `--git-dir=${context.gitDir}`,
      `--work-tree=${context.workTree}`,
      '-c', 'core.hooksPath=/dev/null',
      '-c', 'commit.gpgSign=false',
      '-c', 'core.fsmonitor=false',
      '-c', 'core.untrackedCache=false',
      '-c', 'core.attributesFile=/dev/null',
      '-c', 'credential.helper=',
      '-c', 'credential.interactive=never',
      '-c', 'protocol.file.allow=never',
      '-c', 'diff.external=',
      ...neutralizedFilters,
      ...args
    ], {
      encoding: 'utf8',
      ...spawnOptions,
      env: isolatedGitEnvironment(requestedEnv)
    });
  }
  function repositoryMergeDriverKeys(directory) {
    const context = resolveSafeGitContext(directory, { allowUnsafeConfig: true });
    return context.violations.filter(item => /^merge\..*\.driver$/.test(item.key)).map(item => item.key);
  }
  function repositoryGitPolicyViolations(directory) {
    return resolveSafeGitContext(directory, { allowUnsafeConfig: true }).violations;
  }

  return {
    mergeGit,
    providerCliExecutionEnv,
    repositoryGitPolicyViolations,
    resolveSafeGitContext,
    restrictedExecutionEnv
  };
}
