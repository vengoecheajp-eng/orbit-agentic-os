import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { readRepositoryFile } from './repository-file.mjs';
import { buildSourceGraph, isSourcePath } from './source-graph.mjs';

export function projectTaskDetail(project, task) {
  const title = String(Array.isArray(task) ? task[0] : task?.title || '').trim();
  const due = Array.isArray(task) ? task[1] : task?.due;
  const completed = Boolean(Array.isArray(task) ? task[2] : task?.completed);
  const customDescription = Array.isArray(task) ? task[3] : task?.description;
  const customPurpose = Array.isArray(task) ? task[4] : task?.purpose;
  const verb = title.match(/^(build|implement|integrate|configure|verify|run|test|optimize|calibrate|sync|deploy|unify)\b/i)?.[1]?.toLowerCase();
  const verbDetails = {
    build: 'Create and connect the capability described in this task.', implement: 'Turn the requested capability into working product behavior.', integrate: 'Connect the systems so their information and workflows work together.', configure: 'Set up the required settings, rules, and integrations safely.', verify: 'Measure and confirm that the behavior and data are correct.', run: 'Exercise the complete workflow and document any failures.', test: 'Validate the workflow against realistic success and failure scenarios.', optimize: 'Improve performance without changing the intended product behavior.', calibrate: 'Tune the settings so output is consistent and reliable.', sync: 'Keep the connected data and notifications current and reliable.', deploy: 'Make the completed capability available in its intended environment.', unify: 'Make currently separate interactions behave as one coherent workflow.'
  };
  return {
    title,
    due: due || 'Unscheduled',
    completed,
    description: customDescription || `${verbDetails[verb] || 'Complete the work described in this task.'} Specifically: ${title}.`,
    purpose: customPurpose || `This advances ${project.name} toward its current goal: ${project.next || project.summary || 'the next planned milestone'}.`,
    suggestedPrompt: `Work on this specific project task: ${title}. First inspect the relevant code and project context. Implement only what is needed, verify the result with relevant tests, and report the changed files and any remaining risks.`
  };
}
export function readProjectSourceGraph(repoPath) {
  const listed = spawnSync('git', ['-C', repoPath, 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8', maxBuffer: 2_000_000 });
  if (listed.status !== 0) throw new Error('Orbit could not list repository files.');
  const paths = listed.stdout.split('\0').filter(isSourcePath);
  const files = [];
  for (const path of paths.slice(0, 180)) {
    try { files.push({ path, content: readRepositoryFile(repoPath, join(repoPath, path), 80_000).content }); }
    catch { /* unreadable or linked files stay off the map */ }
  }
  const graph = buildSourceGraph(files);
  return { ...graph, truncated: paths.length > 180 };
}
export function normalizeProjectTasks(value) {
  const tasks = (Array.isArray(value) ? value : []).slice(0, 50).flatMap(task => {
    const item = Array.isArray(task) ? task : [task?.title, task?.due, task?.completed, task?.description, task?.purpose, task?.dependsOn];
    const title = String(item[0] ?? '').trim().slice(0, 300);
    if (!title) return [];
    const normalized = [title, String(item[1] ?? 'Next step').trim().slice(0, 100), item[2] === true];
    const description = String(item[3] ?? '').trim().slice(0, 4000);
    const purpose = String(item[4] ?? '').trim().slice(0, 2000);
    const dependsOn = [...new Set((Array.isArray(item[5]) ? item[5] : []).map(entry => String(entry || '').trim()).filter(Boolean))].slice(0, 12);
    if (description || purpose || dependsOn.length) normalized.push(description, purpose);
    if (dependsOn.length) normalized.push(dependsOn);
    return [normalized];
  });
  return tasks.length ? tasks : [['Write the project brief', 'Next step', false]];
}
