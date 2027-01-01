import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { projectDirectoryName, starterWorkspaceFiles } from './starter-workspace.mjs';

export function createStarterRoom({ projectsRoot, generateDefaultMemory }) {
  const PROJECTS_ROOT = projectsRoot;
  function writeStarterWorkspace(project) {
    const directory = join(PROJECTS_ROOT, projectDirectoryName(project.name));
    if (existsSync(directory)) throw new Error(`A local Orbit workspace already exists at ${directory}. Choose a different project name or connect that folder instead.`);
    const files = starterWorkspaceFiles(project);

    try {
      mkdirSync(join(directory, 'src'), { recursive: true, mode: 0o700 });
      for (const [relativePath, content] of Object.entries(files)) writeFileSync(join(directory, relativePath), content, 'utf8');
      writeFileSync(join(directory, 'PROJECT_MEMORY.md'), generateDefaultMemory({ ...project, repoPath: directory }), 'utf8');

      const initialize = spawnSync('git', ['init', '-b', 'main'], { cwd: directory, encoding: 'utf8', timeout: 10000 });
      if (initialize.status !== 0) throw new Error(initialize.stderr.trim() || 'Git could not initialize the starter workspace.');
      spawnSync('git', ['config', 'user.name', 'Orbit Local'], { cwd: directory, encoding: 'utf8', timeout: 5000 });
      spawnSync('git', ['config', 'user.email', 'orbit@local.invalid'], { cwd: directory, encoding: 'utf8', timeout: 5000 });
      const add = spawnSync('git', ['add', '.'], { cwd: directory, encoding: 'utf8', timeout: 10000 });
      if (add.status !== 0) throw new Error(add.stderr.trim() || 'Git could not stage the starter workspace.');
      const commit = spawnSync('git', ['commit', '-m', 'chore: initialize Orbit MVP'], { cwd: directory, encoding: 'utf8', timeout: 10000 });
      if (commit.status !== 0) throw new Error(commit.stderr.trim() || 'Git could not create the initial workspace commit.');
      return directory;
    } catch (error) {
      if (existsSync(directory)) rmSync(directory, { recursive: true, force: true });
      throw error;
    }
  }
  return { writeStarterWorkspace };
}
