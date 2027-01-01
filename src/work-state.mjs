// Shared presentation rules: terminal runs must not inherit stale review gates.
export function workState(run) {
  if (['merged', 'discarded', 'cancelled'].includes(run.status)) return 'completed';
  if (run.status === 'awaiting_input') return 'reply';
  if (['failed', 'needs_model'].includes(run.status)) return 'failed';
  if (run.status === 'repairing' || run.gateStatus === 'repairing') return 'repairing';
  if (run.status === 'queued') return 'queued';
  if (run.status === 'running') return 'running';
  if (run.gateStatus === 'needs_attention') return 'attention';
  if (run.gateStatus === 'verified_ready') return 'ready';
  if (run.status === 'awaiting_review') return 'review';
  if (run.status === 'completed') return 'completed';
  return 'attention';
}

export const needsDecision = run => ['reply', 'failed', 'attention', 'review', 'ready'].includes(workState(run));
export const isWorking = run => ['running', 'repairing'].includes(workState(run));

// Four stops a new person can follow: asked, working, checks, your decision.
export function plainProgress(run = {}) {
  const status = run.status;
  const gate = run.gateStatus;
  if (status === 'merged') return { index: 4, tone: 'merged' };
  if (status === 'cancelled' || status === 'discarded') return { index: 1, tone: 'stopped' };
  if (run.interrupted) return { index: 1, tone: 'resume' };
  if (status === 'awaiting_dependency_approval' || gate === 'dependency_approval') return { index: 1, tone: 'answer' };
  const state = workState(run);
  if (state === 'queued') return { index: 0, tone: 'wait' };
  if (state === 'reply') return { index: 1, tone: 'answer' };
  if (state === 'running') return { index: 1, tone: 'watch' };
  if (state === 'repairing') return { index: 2, tone: 'watch' };
  if (state === 'failed') return { index: 2, tone: 'look' };
  if (state === 'ready') return { index: 3, tone: 'accept' };
  // Nothing to run is not the same as a failed test.
  if (state === 'attention' && /found no executable/.test(run.gateMessage || '')) return { index: 3, tone: 'unchecked' };
  if (state === 'review' || state === 'attention') return { index: 3, tone: 'look' };
  if (state === 'completed') return { index: 4, tone: 'done' };
  return { index: 1, tone: 'watch' };
}

export function nextMove(run = {}) {
  if (run.status === 'awaiting_dependency_approval' || run.gateStatus === 'dependency_approval') {
    return { does: 'packages', en: 'Look at the packages', es: 'Mira los paquetes' };
  }
  const moves = {
    answer: { does: 'answer', en: 'Answer the helper', es: 'Respóndele al ayudante' },
    look: { does: 'look', en: 'Look at what failed', es: 'Mira lo que no pasó' },
    accept: { does: 'decide', en: 'You decide', es: 'Tú decides' },
    resume: { does: 'resume', en: 'Continue', es: 'Seguir' },
    unchecked: { does: 'look', en: 'Look at the change', es: 'Mira el cambio' }
  };
  return moves[plainProgress(run).tone] || null;
}

export function whoDecides(run = {}) {
  if (run.status === 'awaiting_dependency_approval' || run.gateStatus === 'dependency_approval') {
    return {
      en: 'New packages are waiting. Nothing is installed until you say yes.',
      es: 'Hay paquetes nuevos esperando. No se instala nada hasta que tú digas que sí.'
    };
  }
  const tone = plainProgress(run).tone;
  if (tone === 'accept') return {
    en: 'The tests said yes. Now you decide. If you like it, add it. If not, throw it away.',
    es: 'Las pruebas dijeron que sí. Ahora tú decides. Si te gusta, lo unes. Si no, lo tiras.'
  };
  if (tone === 'unchecked') return {
    en: 'There were no tests to run, so nothing is verified yet. Add a check and verify again.',
    es: 'No había pruebas que correr, así que nada está verificado. Agrega una prueba y verifica de nuevo.'
  };
  if (tone === 'look') return {
    en: 'The tests said no. Do not add this yet. Look at what failed.',
    es: 'Las pruebas dijeron que no. Todavía no lo unas. Mira lo que no pasó.'
  };
  if (tone === 'answer') return {
    en: 'The helper is asking you. The tests have not decided yet.',
    es: 'El ayudante te está preguntando. Las pruebas todavía no deciden.'
  };
  return null;
}

export function packageDoorSentence(plans = []) {
  const runsCode = plans.some(plan => plan && plan.requiresScriptsConsent);
  if (runsCode) return {
    en: 'Some of these can run code on your computer while they install. Say yes only if you trust them.',
    es: 'Algunos de estos pueden correr código en tu computadora mientras se instalan. Di que sí solo si confías en ellos.'
  };
  return {
    en: 'These only download. They do not run extra programs. Nothing happens until you say yes.',
    es: 'Estos solo se descargan. No corren programas extra. No pasa nada hasta que tú digas que sí.'
  };
}
export function runTime(run) {
  return Math.max(0, ...['updatedAt', 'finishedAt', 'createdAt'].map(key => Date.parse(run[key]) || 0));
}
export function workTitle(run) {
  return String(run.taskTitle || run.prompt || 'Untitled request').replace(/\s+/g, ' ').trim();
}
export function sortWork(runs) {
  const rank = { reply: 0, failed: 1, attention: 2, review: 3, ready: 4, repairing: 5, running: 6, queued: 7, completed: 8 };
  return [...runs].sort((a, b) => rank[workState(a)] - rank[workState(b)] || runTime(b) - runTime(a) || String(a.id).localeCompare(String(b.id)));
}
export function recentProjects(projects, runs) {
  const times = new Map();
  for (const run of runs) times.set(run.projectId, Math.max(times.get(run.projectId) || 0, runTime(run)));
  const timestamp = project => Math.max(times.get(project.id) || 0, Date.parse(project.updatedAt) || 0, Date.parse(project.createdAt) || 0);
  return [...projects].sort((a, b) => timestamp(b) - timestamp(a));
}
export function filterWork(runs, { filter = 'all', projectId = '', query = '' } = {}) {
  const needle = query.trim().toLowerCase();
  return sortWork(runs).filter(run => {
    const state = workState(run);
    const matches = filter === 'all' || (filter === 'running' && isWorking(run)) ||
      (filter === 'needs' && ['reply', 'failed', 'attention', 'review'].includes(state)) ||
      (filter === 'ready' && state === 'ready') || (filter === 'completed' && state === 'completed') ||
      (filter === 'queued' && state === 'queued');
    return matches && (!projectId || run.projectId === projectId) &&
      (!needle || [workTitle(run), run.projectName, run.provider, run.model, run.status].join(' ').toLowerCase().includes(needle));
  });
}
