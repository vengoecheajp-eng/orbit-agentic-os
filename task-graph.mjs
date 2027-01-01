// Task order and exclusive file claims. Tasks stay in the existing tuple
// shape; a dependency list is optional at index 5 (titles of earlier tasks).

export const CLAIM_STATUSES = new Set(['queued', 'running', 'awaiting_review', 'awaiting_input', 'repairing']);

function taskTitle(task) {
  if (Array.isArray(task)) return String(task[0] || '').trim();
  return String(task?.title || '').trim();
}

function taskCompleted(task) {
  if (Array.isArray(task)) return task[2] === true;
  return task?.completed === true || task?.done === true;
}

function dependencyTitles(task) {
  const raw = Array.isArray(task) ? task[5] : task?.dependsOn;
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.map(item => String(item || '').trim()).filter(Boolean))].slice(0, 12);
}

export function buildTaskGraph(tasks = []) {
  const list = Array.isArray(tasks) ? tasks : [];
  const indexesByTitle = new Map();
  list.forEach((task, index) => {
    const title = taskTitle(task);
    if (!title || indexesByTitle.has(title)) return;
    indexesByTitle.set(title, index);
  });
  const nodes = list.map((task, index) => {
    const title = taskTitle(task);
    const missing = [];
    const dependsOn = [];
    for (const name of dependencyTitles(task)) {
      const target = indexesByTitle.get(name);
      if (target === undefined || target === index) missing.push(name);
      else dependsOn.push(target);
    }
    return { index, title, completed: taskCompleted(task), dependsOn, missing, waitingOn: [], cycle: false };
  });
  const pending = new Set(nodes.filter(node => !node.completed).map(node => node.index));
  const indegree = new Map(nodes.map(node => [node.index, node.dependsOn.filter(index => pending.has(index)).length]));
  const queue = [...indegree.entries()].filter(([, degree]) => degree === 0).map(([index]) => index);
  const seen = new Set();
  while (queue.length) {
    const index = queue.shift();
    seen.add(index);
    for (const node of nodes) {
      if (!node.dependsOn.includes(index) || !pending.has(node.index)) continue;
      indegree.set(node.index, indegree.get(node.index) - 1);
      if (indegree.get(node.index) === 0) queue.push(node.index);
    }
  }
  for (const node of nodes) {
    const unfinished = node.dependsOn.filter(index => pending.has(index)).map(index => nodes[index].title);
    node.waitingOn = [...unfinished, ...node.missing];
    node.cycle = pending.has(node.index) && !seen.has(node.index);
  }
  return {
    nodes,
    ready: nodes.filter(node => !node.completed && !node.cycle && node.waitingOn.length === 0).map(node => node.index),
    blocked: nodes.filter(node => !node.completed && (node.cycle || node.waitingOn.length > 0)).map(node => ({ index: node.index, title: node.title, waitingOn: node.waitingOn, cycle: node.cycle }))
  };
}

export function taskReadiness(tasks, index) {
  if (!Number.isInteger(index) || index < 0) return { ok: false, error: 'Task not found.' };
  const graph = buildTaskGraph(tasks);
  const node = graph.nodes[index];
  if (!node || !node.title) return { ok: false, error: 'Task not found.' };
  if (node.completed) return { ok: false, error: 'That task is already complete.' };
  if (node.cycle) return { ok: false, error: 'That task is part of a dependency cycle.', waitingOn: node.waitingOn };
  if (node.waitingOn.length) return { ok: false, error: 'That task is waiting on earlier tasks.', waitingOn: node.waitingOn };
  return { ok: true };
}

export function normalizeClaimPaths(paths = []) {
  if (paths === undefined || paths === null) return [];
  if (!Array.isArray(paths)) throw Object.assign(new Error('Claimed paths must be a list.'), { status: 400 });
  if (paths.length > 40) throw Object.assign(new Error('A run can claim at most 40 paths.'), { status: 400 });
  const normalized = [];
  for (const raw of paths) {
    const path = String(raw || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
    if (!path || path.length > 240 || path.startsWith('/') || /^[A-Za-z]:/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
      throw Object.assign(new Error('Claimed paths must stay inside the repository.'), { status: 400 });
    }
    normalized.push(path);
  }
  return [...new Set(normalized)];
}

export function claimHolders(runs = []) {
  return runs.flatMap(run => {
    if (!run?.claim || !CLAIM_STATUSES.has(run.status)) return [];
    return [{ runId: run.id, paths: Array.isArray(run.claim.paths) ? run.claim.paths : [], taskKey: String(run.claim.taskKey || ''), peers: Array.isArray(run.parallelPeers) ? run.parallelPeers : [] }];
  });
}

export function claimConflict(holders, { runId, paths = [], taskKey = '', peers = [] } = {}) {
  const allowed = new Set([runId, ...peers]);
  for (const holder of holders) {
    if (!holder || allowed.has(holder.runId)) continue;
    if (taskKey && holder.taskKey === taskKey) return { runId: holder.runId, taskKey, paths: [] };
    const overlap = paths.filter(path => holder.paths.includes(path));
    if (overlap.length) return { runId: holder.runId, taskKey: holder.taskKey, paths: overlap };
  }
  return null;
}
