import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { customIndexEcosystems, dependencyRequestHash, dependencySnapshotsOnlyLockfilesChanged, dependencySource, diffManifest, expectedInstallLockfiles, hasDependencyChanges, installInvocation, installStepSignature, lockedPublicSourceEnv, lockInstallStepsToReviewedSources, npmConfigIsPublicOnly, officialSourceUrl, projectSetupRule, publicNpmRegistry, registryDisplay, registryName, rememberSetup, rememberedSetup, safeDependencyRelativePath, setupLockNames, setupMemoryKey, summarizeInstallError } from '../dependency-gate.mjs';

describe('dependency diff', () => {
  it('reports new packages, version changes, and install scripts', () => {
    const diff = diffManifest(
      { dependencies: { react: '^19.0.0' }, scripts: { build: 'vite build' } },
      { dependencies: { react: '^20.0.0', zod: '^3.23.0' }, devDependencies: { vitest: '^3.0.0' }, scripts: { build: 'vite build --debug', postinstall: 'node setup.js' } }
    );
    expect(diff.added).toEqual([
      { name: 'zod', section: 'dependencies', spec: '^3.23.0', source: 'registry' },
      { name: 'vitest', section: 'devDependencies', spec: '^3.0.0', source: 'registry' }
    ]);
    expect(diff.changed).toEqual([{ name: 'react', section: 'dependencies', from: '^19.0.0', to: '^20.0.0', source: 'registry' }]);
    // Only install-time scripts need approval; editing `build` does not.
    expect(diff.scripts).toEqual([{ name: 'postinstall', from: null, to: 'node setup.js' }]);
  });

  it('ignores removals and packages that only move between sections', () => {
    const diff = diffManifest(
      { dependencies: { vitest: '^3.0.0', lodash: '^4.0.0' } },
      { devDependencies: { vitest: '^3.0.0' } }
    );
    expect(hasDependencyChanges(diff)).toBe(false);
  });

  it('treats every dependency of a brand-new package.json as new', () => {
    const diff = diffManifest({}, { dependencies: { express: '^5.0.0' } });
    expect(diff.added.map(entry => entry.name)).toEqual(['express']);
  });

  it('classifies where a package would be installed from', () => {
    expect(dependencySource('^1.2.3')).toBe('registry');
    expect(dependencySource('latest')).toBe('registry');
    expect(dependencySource('file:../lib')).toBe('local');
    expect(dependencySource('github:user/repo')).toBe('git');
    expect(dependencySource('user/repo#main')).toBe('git');
    expect(dependencySource('git+https://example.invalid/r.git')).toBe('git');
    expect(dependencySource('https://example.invalid/p.tgz')).toBe('url');
    expect(dependencySource('workspace:*')).toBe('workspace');
    expect(dependencySource('npm:string-width@^4')).toBe('alias');
    expect(registryName('sw', 'npm:string-width@^4')).toBe('string-width');
    expect(registryName('scoped', 'npm:@scope/pkg@1')).toBe('@scope/pkg');
  });

  it('gives a different hash to a different request', () => {
    const one = [{ path: 'package.json', ...diffManifest({}, { dependencies: { a: '1' } }) }];
    const two = [{ path: 'package.json', ...diffManifest({}, { dependencies: { a: '2' } }) }];
    expect(dependencyRequestHash(one)).toBe(dependencyRequestHash(structuredClone(one)));
    expect(dependencyRequestHash(one)).not.toBe(dependencyRequestHash(two));
  });
});

describe('install commands', () => {
  let directory;
  afterEach(() => { if (directory) rmSync(directory, { recursive: true, force: true }); });
  const project = files => {
    directory = mkdtempSync(join(tmpdir(), 'orbit-install-'));
    writeFileSync(join(directory, 'package.json'), JSON.stringify(files.manifest || { name: 'x' }));
    for (const file of files.extra || []) writeFileSync(join(directory, file), '');
    return directory;
  };

  it('never writes a lockfile when installing declared dependencies in the main repo', () => {
    expect(installInvocation(project({}), 'frozen').label).toBe('npm install --no-package-lock --no-audit --no-fund');
  });

  it('uses the lockfile and package manager the project already has', () => {
    expect(installInvocation(project({ extra: ['package-lock.json'] }), 'frozen').label).toBe('npm ci --no-audit --no-fund');
    rmSync(directory, { recursive: true, force: true });
    expect(installInvocation(project({ extra: ['pnpm-lock.yaml'] }), 'frozen').label).toBe('pnpm install --frozen-lockfile');
    rmSync(directory, { recursive: true, force: true });
    expect(installInvocation(project({ extra: ['yarn.lock', '.yarnrc.yml'] }), 'frozen').label).toBe('yarn install --immutable');
    rmSync(directory, { recursive: true, force: true });
    expect(installInvocation(project({ manifest: { packageManager: 'bun@1.2.0' } }), 'update').label).toBe('bun install');
  });

  it('updates the lockfile when installing approved dependencies in a worktree', () => {
    expect(installInvocation(project({ extra: ['package-lock.json'] }), 'update').label).toBe('npm install --no-audit --no-fund');
  });
});

describe('dependency safety notes', () => {
  it('keeps a normal file path and refuses one that tries to climb out', () => {
    expect(safeDependencyRelativePath('apps\\web/package.json')).toBe('apps/web/package.json');
    expect(() => safeDependencyRelativePath('../secret')).toThrow(/cannot safely inspect/);
    expect(() => safeDependencyRelativePath('/etc/passwd')).toThrow(/cannot safely inspect/);
  });

  it('keeps the useful install error and drops the long log', () => {
    const output = 'npm ERR! 404 Not Found - GET left-pad\n    at Module._load\nA complete log of this run can be found in /tmp/npm.log';
    expect(summarizeInstallError(output)).toBe('404 Not Found - GET left-pad');
    expect(summarizeInstallError('')).toBe('The package manager exited with an error.');
  });
});

describe('dependency source rules', () => {
  it('trusts only the public npm address and hides a password in the label', () => {
    expect(publicNpmRegistry('https://registry.npmjs.org/left-pad')).toBe('https://registry.npmjs.org');
    expect(publicNpmRegistry('https://user:secret@registry.npmjs.org')).toBeNull();
    expect(publicNpmRegistry('http://registry.npmjs.org')).toBeNull();
    expect(registryDisplay('https://user:secret@example.com/repo?token=1')).toBe('https://example.com/repo');
    expect(officialSourceUrl('python', 'https://pypi.org/simple/leftpad/')).toBe(true);
    expect(officialSourceUrl('python', 'https://example.com/simple')).toBe(false);
  });

  it('rejects a config that carries a token and keeps a public registry', () => {
    expect(npmConfigIsPublicOnly('registry=https://registry.npmjs.org\n# note')).toBe(true);
    expect(npmConfigIsPublicOnly('//registry.npmjs.org/:_authToken=secret')).toBe(false);
    expect(customIndexEcosystems([{ ecosystem: 'python', added: [{ source: 'private' }], changed: [] }])).toEqual(['python']);
  });

  it('pins the public source and allows only the matching lockfile to change', () => {
    expect(lockedPublicSourceEnv('npm').npm_config_registry).toBe('https://registry.npmjs.org');
    expect(lockedPublicSourceEnv('composer', '/tmp/composer-home').COMPOSER_HOME).toBe('/tmp/composer-home');
    const pinned = lockInstallStepsToReviewedSources('go', [{ command: 'go', args: ['mod', 'download'], env: { GOPROXY: 'https://example.com' } }]);
    expect(pinned[0].env.GOPROXY).toBe('https://example.com');
    expect(pinned[0].env.GOSUMDB).toBe('sum.golang.org');
    expect(installStepSignature(pinned)).toContain('go');
    const before = [{ path: 'package-lock.json', sha: 'a' }];
    const after = [{ path: 'package-lock.json', sha: 'b' }];
    expect(dependencySnapshotsOnlyLockfilesChanged(before, after, new Set(['package-lock.json']))).toBe(true);
    expect(dependencySnapshotsOnlyLockfilesChanged(before, [{ path: 'package.json', sha: 'c' }], new Set(['package-lock.json']))).toBe(false);
    expect(expectedInstallLockfiles('go', 'apps/api', '/tmp/project')).toEqual(new Set(['apps/api/go.sum']));
  });
});

describe('project setup door', () => {
  it('offers JavaScript and Python, plus PHP, Elixir, and Dart when their lock is present', () => {
    expect(projectSetupRule('npm')).toEqual({ folder: 'node_modules' });
    expect(projectSetupRule('python').folder).toBe('.venv');
    expect(projectSetupRule('composer').lockfile).toBe('composer.lock');
    expect(projectSetupRule('hex').lockfile).toBe('mix.lock');
    expect(projectSetupRule('pub').lockfile).toBe('pubspec.lock');
    expect(projectSetupRule('cargo').lockfile).toBe('Cargo.lock');
    expect(projectSetupRule('go').fetchesOnly).toBe(true);
    expect(projectSetupRule('ruby').runsCode).toBe(true);
    expect(projectSetupRule('nuget').lockfile).toBe('packages.lock.json');
    expect(projectSetupRule('swift').lockfile).toBe('Package.resolved');
    expect(projectSetupRule('maven').lockfile).toBe('pom.xml');
    expect(projectSetupRule('maven').runsCode).toBe(true);
    expect(setupLockNames(projectSetupRule('gradle'))).toContain('build.gradle');
    expect(projectSetupRule('gradle').runsCode).toBe(true);
    const key = setupMemoryKey('cargo', '.', 'lock-v1');
    expect(rememberedSetup({}, key)).toBe(false);
    expect(rememberedSetup(rememberSetup({}, key), key)).toBe(true);
    expect(setupMemoryKey('cargo', '.', 'lock-v2')).not.toBe(key);
  });
});
