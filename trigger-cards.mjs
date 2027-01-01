import { calculateRealProgress } from './home-cards.mjs';

const TITLE_LIMIT = 100;
// Cards made from private messages stay out of the client portal.
export const isInternalTask = task => task?.[5] === 'internal';
const taskTitle = task => String(Array.isArray(task) ? task[0] : task?.title || '').trim();

// A message that starts work also gets a card on the project's task board.
// The board already derives each card's column from the runs linked to it.
export function createTriggerCards({ readProjects, writeProjects }) {
  function addTriggerCard(run, { source, text = run.prompt } = {}) {
    try {
      const projects = readProjects();
      const project = projects.find(item => item.id === run.projectId);
      if (!project) return null;
      if (!Array.isArray(project.tasks)) project.tasks = [];
      const firstLine = String(text || '').trim().split('\n')[0].slice(0, TITLE_LIMIT).trim() || 'Remote task';
      // Runs also match cards by title, so two identical messages need two titles.
      const taken = new Set(project.tasks.map(taskTitle));
      let title = firstLine;
      for (let copy = 2; taken.has(title); copy += 1) title = `${firstLine} (${copy})`;
      project.tasks.push([title, `From ${source}`, false, String(text || '').trim().slice(0, 4000), '', 'internal']);
      project.progress = calculateRealProgress(project);
      writeProjects(projects);
      run.taskIndex = project.tasks.length - 1;
      run.taskTitle = title;
      return title;
    } catch (error) {
      // The board is bookkeeping: it must never stop the requested run.
      console.warn('Could not add a task board card:', error.message);
      return null;
    }
  }
  return { addTriggerCard };
}
