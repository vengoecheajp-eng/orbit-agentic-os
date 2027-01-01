import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { ECOSYSTEMS, classifyPath, diffParsed, npmSource, stepLabel } from './ecosystems.mjs';

// Rules for Orbit's dependency approval gate: what counts as a change that
// needs a human decision, and how one exact request is identified. Parsing
// and install commands for every ecosystem live in ecosystems.mjs.

export const DEPENDENCY_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
export { NPM_INSTALL_SCRIPTS as INSTALL_LIFECYCLE_SCRIPTS } from './ecosystems.mjs';
export const dependencySource = npmSource;

// Registry name to look up for an npm dependency (resolves `npm:` aliases).
export function registryName(name, spec) {
  const alias = String(spec || '').match(/^npm:((?:@[^/]+\/)?[^@]+)/i);
  return alias ? alias[1] : name;
}

// npm-specific convenience: diff two parsed package.json objects.
export function diffManifest(baseManifest = {}, nextManifest = {}) {
  const parse = ECOSYSTEMS.npm.manifests[0].parse;
  return diffParsed(parse(JSON.stringify(baseManifest || {})), parse(JSON.stringify(nextManifest || {})));
}

export function hasDependencyChanges(diff) {
  return Boolean(diff && (diff.added?.length || diff.changed?.length || diff.scripts?.length || diff.raw));
}

// Identifies one exact set of requested changes, so an approval can never be
// applied to a different list than the one the reviewer saw.
export function dependencyRequestHash(manifests, context = {}) {
  const stable = {
    manifests: manifests.map(manifest => ({
      path: manifest.path,
      ecosystem: manifest.ecosystem,
      kind: manifest.kind,
      directory: manifest.directory,
      identity: manifest.identity || null,
      added: manifest.added,
      changed: manifest.changed,
      scripts: manifest.scripts,
      raw: manifest.raw ? manifest.raw.sha : undefined
    })),
    // Effective package sources can be declared in an unchanged sibling file
    // (for example .npmrc or pyproject.toml). Bind those exact bytes to the
    // approval as well, otherwise a reviewed public install could be redirected
    // to a different registry before the package manager starts.
    sourceInputs: Array.isArray(context.sourceInputs) ? context.sourceInputs : []
  };
  return createHash('sha256').update(JSON.stringify(stable)).digest('hex');
}

export function detectPackageManager(directory) {
  const has = file => existsSync(join(directory, file));
  if (has('pnpm-lock.yaml')) return { manager: 'pnpm', lockfile: true };
  if (has('yarn.lock')) return { manager: 'yarn', lockfile: true, berry: has('.yarnrc.yml') };
  if (has('bun.lock') || has('bun.lockb')) return { manager: 'bun', lockfile: true };
  if (has('package-lock.json') || has('npm-shrinkwrap.json')) return { manager: 'npm', lockfile: true };
  let declared = '';
  try { declared = String(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).packageManager || ''); } catch { /* Fall back to npm. */ }
  const manager = ['pnpm', 'yarn', 'bun'].find(name => declared.startsWith(`${name}@`)) || 'npm';
  return { manager, lockfile: false, berry: manager === 'yarn' && has('.yarnrc.yml') };
}

// npm-family install command for one directory (see ecosystems.mjs for others).
export function installInvocation(directory, mode = 'frozen', options = {}) {
  const [step] = ECOSYSTEMS.npm.install(directory, mode, options);
  return { ...step, label: stepLabel(step) };
}

export function declaresDependencies(manifest) {
  return DEPENDENCY_SECTIONS.some(name => manifest?.[name] && Object.keys(manifest[name]).length > 0);
}

export function safeDependencyRelativePath(path) {
  const value = String(path || '').replaceAll('\\', '/');
  if (!value || value.startsWith('/') || value.split('/').some(part => !part || part === '.' || part === '..') || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error(`Orbit cannot safely inspect dependency path ${JSON.stringify(value)}.`);
  }
  return value;
}

const PROJECT_SETUP_RULES = Object.freeze({
  npm: { folder: 'node_modules' },
  python: { folder: '.venv' },
  composer: { folder: 'vendor', lockfile: 'composer.lock' },
  hex: { folder: 'deps', lockfile: 'mix.lock' },
  pub: { folder: '.dart_tool', lockfile: 'pubspec.lock' },
  // These download into a shared cache, not a project folder. The install
  // command only fetches. It does not build the packages.
  cargo: { memory: true, fetchesOnly: true, lockfile: 'Cargo.lock' },
  go: { memory: true, fetchesOnly: true, lockfile: 'go.sum' },
  // These can run package code while installing. Orbit asks once and remembers
  // the yes. There is no silent safe install for them.
  ruby: { memory: true, runsCode: true, lockfile: 'Gemfile.lock' },
  nuget: { memory: true, runsCode: true, lockfile: 'packages.lock.json' },
  swift: { memory: true, runsCode: true, lockfile: 'Package.resolved' },
  // Java has no separate lockfile, so the pom itself is the list. Gradle uses
  // its lock when present, and the build file when it is not.
  maven: { memory: true, runsCode: true, lockfile: 'pom.xml' },
  gradle: { memory: true, runsCode: true, lockfiles: ['gradle.lockfile', 'buildscript-gradle.lockfile', 'build.gradle', 'build.gradle.kts'] }
});

export function projectSetupRule(ecosystem) {
  return PROJECT_SETUP_RULES[ecosystem] || null;
}

export function setupLockNames(rule) {
  if (!rule) return [];
  if (Array.isArray(rule.lockfiles) && rule.lockfiles.length) return rule.lockfiles;
  return rule.lockfile ? [rule.lockfile] : [];
}

export function setupMemoryKey(ecosystem, directory, lockText) {
  const folder = String(directory || '.').replaceAll('\\', '/').replace(/^\.\//, '') || '.';
  const lock = createHash('sha256').update(String(lockText ?? '')).digest('hex').slice(0, 16);
  return `${ecosystem}:${folder}:${lock}`;
}

export function rememberedSetup(memory, key) {
  return Boolean(key && memory && Object.prototype.hasOwnProperty.call(memory, key));
}

export function rememberSetup(memory, key, at) {
  const next = { ...(memory && typeof memory === 'object' ? memory : {}) };
  if (key) next[key] = at || new Date().toISOString();
  return next;
}

export function summarizeInstallError(output) {
  const lines = String(output || '').split('\n').map(line => line.replace(/^npm (error|ERR!)\s*/i, '').trim()).filter(Boolean);
  const useful = lines.filter(line => !/complete log of this run|^A complete log|^\s*at /i.test(line));
  const flagged = useful.filter(line => /error|not found|404|ENOENT|E\d{3}|could not|failed|missing/i.test(line));
  return (flagged.length ? flagged : useful).slice(0, 3).join(' · ').slice(0, 400) || 'The package manager exited with an error.';
}

export function publicNpmRegistry(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || url.username || url.password || url.hostname !== 'registry.npmjs.org' || (url.port && url.port !== '443')) return null;
    return 'https://registry.npmjs.org';
  } catch { return null; }
}
export function registryDisplay(value) {
  try {
    const url = new URL(String(value || ''));
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.toString().slice(0, 240);
  } catch { return 'custom registry'; }
}
export function customIndexEcosystems(items) {
  const found = new Set(items.filter(item => [...item.added, ...item.changed].some(entry => entry.privateRegistry || entry.source === 'private')).map(item => item.ecosystem));
  return [...found];
}
export const OFFICIAL_SOURCE_HOSTS = Object.freeze({
  npm: new Set(['registry.npmjs.org']),
  python: new Set(['pypi.org', 'files.pythonhosted.org']),
  ruby: new Set(['rubygems.org']),
  composer: new Set(['repo.packagist.org', 'packagist.org']),
  maven: new Set(['repo1.maven.org', 'repo.maven.apache.org']),
  gradle: new Set(['repo1.maven.org', 'repo.maven.apache.org', 'dl.google.com']),
  nuget: new Set(['api.nuget.org']),
  pub: new Set(['pub.dev']),
  hex: new Set(['repo.hex.pm', 'hex.pm'])
});
export function officialSourceUrl(ecosystem, value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && !url.username && !url.password && Boolean(OFFICIAL_SOURCE_HOSTS[ecosystem]?.has(url.hostname));
  } catch { return false; }
}
export function npmConfigIsPublicOnly(text) {
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^[#;]/.test(line)) continue;
    const match = line.match(/^([^=]+?)\s*=\s*(.*?)\s*$/);
    if (!match) return false;
    const key = match[1].trim().toLowerCase();
    const value = match[2].trim();
    if (/(?:^|:|_)auth|token|password|username|cert|key/i.test(key)) return false;
    if (key === 'registry' || key.endsWith(':registry')) {
      if (!officialSourceUrl('npm', value)) return false;
    }
  }
  return true;
}
export function installStepSignature(steps) {
  return JSON.stringify((steps || []).map(step => ({ command: step.command, args: step.args || [], env: step.env || {} })));
}
export function lockedPublicSourceEnv(ecosystem, composerHome = '') {
  switch (ecosystem) {
    case 'npm': return { npm_config_registry: 'https://registry.npmjs.org' };
    case 'python': return { PIP_CONFIG_FILE: '/dev/null', PIP_INDEX_URL: 'https://pypi.org/simple', PIP_EXTRA_INDEX_URL: '', UV_DEFAULT_INDEX: 'https://pypi.org/simple', UV_INDEX_URL: '' };
    case 'cargo': return { CARGO_REGISTRIES_CRATES_IO_INDEX: 'https://github.com/rust-lang/crates.io-index' };
    case 'go': return { GOPROXY: 'https://proxy.golang.org', GOSUMDB: 'sum.golang.org' };
    case 'composer': return { COMPOSER_AUTH: '{}', COMPOSER_HOME: composerHome };
    case 'pub': return { PUB_HOSTED_URL: 'https://pub.dev' };
    case 'hex': return { HEX_MIRROR: 'https://repo.hex.pm' };
    default: return {};
  }
}
export function lockInstallStepsToReviewedSources(ecosystem, steps, composerHome = '') {
  const sourceEnv = lockedPublicSourceEnv(ecosystem, composerHome);
  return (steps || []).map(step => ({ ...step, env: { ...sourceEnv, ...(step.env || {}) } }));
}

export function expectedInstallLockfiles(ecosystem, directory, absoluteDirectory) {
  let names = [];
  if (ecosystem === 'npm') {
    const manager = ECOSYSTEMS.npm.toolFor(absoluteDirectory);
    if (manager === 'npm') names = [existsSync(join(absoluteDirectory, 'npm-shrinkwrap.json')) ? 'npm-shrinkwrap.json' : 'package-lock.json'];
    else if (manager === 'pnpm') names = ['pnpm-lock.yaml'];
    else if (manager === 'yarn') names = ['yarn.lock'];
    else if (manager === 'bun') names = [existsSync(join(absoluteDirectory, 'bun.lockb')) ? 'bun.lockb' : 'bun.lock'];
  } else if (ecosystem === 'python') {
    const lockfile = { uv: 'uv.lock', poetry: 'poetry.lock', pipenv: 'Pipfile.lock', pdm: 'pdm.lock' }[ECOSYSTEMS.python.toolFor(absoluteDirectory)];
    if (lockfile) names = [lockfile];
  } else {
    names = {
      cargo: ['Cargo.lock'],
      go: ['go.sum'],
      ruby: ['Gemfile.lock'],
      composer: ['composer.lock'],
      nuget: ['packages.lock.json'],
      pub: ['pubspec.lock'],
      swift: ['Package.resolved'],
      hex: ['mix.lock']
    }[ecosystem] || [];
  }
  const prefix = directory && directory !== '.' ? `${String(directory).replaceAll('\\', '/').replace(/\/$/, '')}/` : '';
  return new Set(names.map(name => `${prefix}${name}`));
}

export function dependencySnapshotsOnlyLockfilesChanged(beforeInputs, afterInputs, allowedLockfiles = new Set()) {
  const before = new Map((beforeInputs || []).map(input => [input.path, input]));
  const after = new Map((afterInputs || []).map(input => [input.path, input]));
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const prior = before.get(path);
    const next = after.get(path);
    if (JSON.stringify(prior) === JSON.stringify(next)) continue;
    const info = classifyPath(path);
    // Only the lockfile belonging to this exact installer may be created or
    // updated. Deletion and mutations to another manager's lockfile are a new
    // approval request, even though both paths classify as lockfiles.
    if (!info || info.kind !== 'lockfile' || !allowedLockfiles.has(path) || !next) return false;
  }
  return true;
}
