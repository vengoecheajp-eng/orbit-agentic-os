import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createServer } from 'node:net';
import { detectProjects } from './ecosystems.mjs';
import { ORBIT_LINK_NAMES, detachPreviewDependencies, findPreviewDirectory } from './preview-room.mjs';

export function createPreviewSpot({ runsDirectory, activeProcesses, reviewGit }) {
  const RUNS_DIR = runsDirectory;
  function availablePreviewPort() {
    return new Promise((resolvePort, reject) => {
      const server = createServer();
      server.unref();
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        const address = server.address();
        server.close(error => error ? reject(error) : resolvePort(address.port));
      });
    });
  }
  function latestPreviewSource(project) {
    const runs = readdirSync(RUNS_DIR).filter(file => file.endsWith('.json')).flatMap(file => { try { return [JSON.parse(readFileSync(join(RUNS_DIR, file), 'utf8'))]; } catch { return []; } }).filter(item => item.projectId === project.id && item.status === 'awaiting_review' && !activeProcesses.has(item.id) && item.worktreePath && existsSync(item.worktreePath)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    for (const run of runs) {
      const directory = findPreviewDirectory(run.worktreePath);
      if (directory) return { path: directory, runId: run.id, label: directory === run.worktreePath ? 'agent worktree' : `app inside agent worktree (${basename(directory)})` };
    }
    const directory = findPreviewDirectory(project.repoPath);
    return { path: directory, runId: null, label: directory ? (directory === project.repoPath ? 'main repository' : `app inside repository (${basename(directory)})`) : 'no runnable app detected' };
  }
  function removeOrbitLinks(worktreePath) {
    const candidates = new Set([worktreePath, findPreviewDirectory(worktreePath), ...detectProjects(worktreePath).map(item => item.directory)].filter(Boolean));
    detachPreviewDependencies([...candidates].flatMap(root => ORBIT_LINK_NAMES.map(name => join(root, name))));
  }
  function committedOrbitLinks(repoPath, baseBranch, branch) {
    const diff = reviewGit(repoPath, ['diff', '--raw', '--no-abbrev', `${baseBranch}...${branch}`]);
    if (diff.status !== 0) return [];
    return diff.stdout.split('\n').flatMap(line => {
      const [meta, path] = line.split('\t');
      const newMode = meta?.split(' ')[1];
      return newMode === '120000' && ORBIT_LINK_NAMES.includes(basename(path || '')) ? [path] : [];
    });
  }

  return { availablePreviewPort, committedOrbitLinks, latestPreviewSource, removeOrbitLinks };
}
