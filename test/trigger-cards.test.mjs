import { describe, expect, it } from 'vitest';
import { createTriggerCards, isInternalTask } from '../trigger-cards.mjs';

function board(initial) {
  let projects = structuredClone(initial);
  const cards = createTriggerCards({ readProjects: () => structuredClone(projects), writeProjects: next => { projects = next; } });
  return { ...cards, tasks: () => projects[0].tasks };
}

describe('trigger cards', () => {
  it('adds a pending card and links the run to it', () => {
    const { addTriggerCard, tasks } = board([{ id: 'p', tasks: [['Old task', 'Next', true]] }]);
    const run = { projectId: 'p', prompt: 'Fix the login button\nIt does nothing on mobile' };
    addTriggerCard(run, { source: 'Telegram' });
    expect(run).toMatchObject({ taskIndex: 1, taskTitle: 'Fix the login button' });
    expect(tasks()[1]).toEqual(['Fix the login button', 'From Telegram', false, run.prompt, '', 'internal']);
    expect(tasks().filter(task => !isInternalTask(task))).toHaveLength(1);
  });

  it('gives repeated messages distinct titles', () => {
    const { addTriggerCard } = board([{ id: 'p' }]);
    const first = { projectId: 'p', prompt: 'Retry' };
    const second = { projectId: 'p', prompt: 'Retry' };
    addTriggerCard(first, { source: 'WhatsApp' });
    addTriggerCard(second, { source: 'WhatsApp' });
    expect([first.taskTitle, second.taskTitle]).toEqual(['Retry', 'Retry (2)']);
  });

  it('never blocks the run when the board cannot be written', () => {
    const { addTriggerCard } = createTriggerCards({ readProjects: () => [{ id: 'p' }], writeProjects: () => { throw new Error('disk full'); } });
    const run = { projectId: 'p', prompt: 'Work' };
    expect(addTriggerCard(run, { source: 'Telegram' })).toBeNull();
    expect(run.taskTitle).toBeUndefined();
  });
});
